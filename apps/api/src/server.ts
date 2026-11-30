import 'dotenv/config';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { createHash, randomBytes } from 'node:crypto';

const app = Fastify({ logger: true });
const pool = new Pool({ connectionTimeoutMillis: 3000 });

// GET health check

app.get('/health', async (_request, reply) => {
  try {
    await pool.query('SELECT 1');
    return { status: 'ok', database: 'connected' };
  } catch (error) {
    app.log.error({ err: error }, 'Database health check failed');
    return reply.code(503).send({ status: 'unavailable' });
  }
});

// POST /rooms

type CreateRoomBody = {
  question: string;
  hostName: string;
  participantLimit: number;
  nominationsCloseAt: string;
  votingClosesAt: string;
};

app.post<{ Body: CreateRoomBody }>('/rooms', {
  schema: {
    body: {
      type: 'object',
      required: [
        'question',
        'hostName',
        'participantLimit',
        'nominationsCloseAt',
        'votingClosesAt',
      ],
      properties: {
        question: { type: 'string', minLength: 1, maxLength: 200 },
        hostName: { type: 'string', minLength: 1, maxLength: 60 },
        participantLimit: { type: 'integer', minimum: 2, maximum: 2147483647 },
        nominationsCloseAt: { type: 'string', format: 'date-time' },
        votingClosesAt: { type: 'string', format: 'date-time' },
      },
    },
  },
}, async (request, reply) => {
  const { participantLimit, nominationsCloseAt, votingClosesAt } = request.body;
  const question = request.body.question.trim();
  const hostName = request.body.hostName.trim();

  if (!question || !hostName) {
    return reply.code(400).send({ message: 'Enter a question and host name.' });
  }

  const nominationsDeadline = Date.parse(nominationsCloseAt);
  const votingDeadline = Date.parse(votingClosesAt);

  if (
    !Number.isFinite(nominationsDeadline) ||
    !Number.isFinite(votingDeadline) ||
    votingDeadline <= nominationsDeadline
  ) {
    return reply.code(400).send({
      message: 'Voting must close after nominations close.',
    });
  }

  const inviteCode = randomBytes(8).toString('hex');
  const hostToken = randomBytes(32).toString('hex');
  const hostTokenHash = createHash('sha256').update(hostToken).digest('hex');

  const result = await pool.query<{
  room_id: string;
  access_expires_at: Date;
  }>(
    `WITH new_room AS (
       INSERT INTO rooms (
         question,
         participant_limit,
         nominations_close_at,
         voting_closes_at,
         invite_code
       )
       SELECT $1, $2, $3::timestamptz, $4::timestamptz, $6
       WHERE $3::timestamptz > now()
       AND $4::timestamptz <= now() + interval '48 hours'
       RETURNING id
     )
     INSERT INTO memberships (
       room_id,
       display_name,
       role,
       session_token_hash
     )
     SELECT id, $5, 'host', $7 FROM new_room
     RETURNING room_id, access_expires_at`,
    [
      question,
      participantLimit,
      nominationsCloseAt,
      votingClosesAt,
      hostName,
      inviteCode,
      hostTokenHash,
    ],
  );

  const createdHostRow = result.rows[0];

  if (!createdHostRow) {
    return reply.code(400).send({
      message: 'Nominations must close in the future, and voting must end within 48 hours.',
    });
  }

  return reply.code(201).send({
    roomId: createdHostRow.room_id,
    participantLimit,
    joinedCount: 1,
    availableSlots: participantLimit - 1,
    inviteCode,
    hostToken,
    accessExpiresAt: createdHostRow.access_expires_at,
  });
});

// POST /rooms/join
type JoinRoomBody = {
  inviteCode: string;
  displayName: string;
};

app.post<{ Body: JoinRoomBody }>('/rooms/join', {
  schema: {
    body: {
      type: 'object',
      required: ['inviteCode', 'displayName'],
      properties: {
        inviteCode: { type: 'string', pattern: '^[0-9a-fA-F]{16}$' },
        displayName: { type: 'string', minLength: 1, maxLength: 60 },
      },
    },
  },
}, async (request, reply) => {
  const inviteCode = request.body.inviteCode.toLowerCase();
  const displayName = request.body.displayName.trim();

  if (!displayName) {
    return reply.code(400).send({ message: 'Enter a display name.' });
  }

  const guestToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(guestToken).digest('hex');
  const client = await pool.connect();

  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');

    const roomResult = await client.query<{
      id: string;
      participant_limit: number;
    }>(
      `SELECT id, participant_limit
       FROM rooms
       WHERE invite_code = $1
       FOR UPDATE`,
      [inviteCode],
    );

    const room = roomResult.rows[0];

    if (!room) {
      await client.query('ROLLBACK');
      return reply.code(404).send({ message: 'Invite code not found.' });
    }

    const countResult = await client.query<{ joined_count: number }>(
      `SELECT count(*)::int AS joined_count
       FROM memberships
       WHERE room_id = $1`,
      [room.id],
    );

    const joinedCount = countResult.rows[0].joined_count;
    const hasSpace = joinedCount < room.participant_limit;

    const memberResult = await client.query<{
      id: string;
      access_expires_at: Date;
    }>(
      `INSERT INTO memberships (room_id, display_name, role, session_token_hash)
       SELECT id, $2, 'guest', $3
       FROM rooms
       WHERE id = $1
         AND nominations_close_at > clock_timestamp()
         AND $4::boolean
       RETURNING id, access_expires_at`,
      [room.id, displayName, tokenHash, hasSpace],
    );

    if (!memberResult.rows[0]) {
      await client.query('ROLLBACK');
      return reply.code(409).send({
        message: hasSpace ? 'Joining has closed.' : 'This vote is full.',
      });
    }

    await client.query('COMMIT');

    return reply.code(201).send({
      roomId: room.id,
      participantLimit: room.participant_limit,
      joinedCount: joinedCount + 1,
      availableSlots: room.participant_limit - joinedCount - 1,
      guestToken,
      accessExpiresAt: memberResult.rows[0].access_expires_at,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

// POST /rooms/open

app.post('/rooms/open', async (request, reply) => {
  const code = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!code) {
    return reply.code(401).send({
      message: 'Enter your 64-character private access code. Use shared invite codes to join.',
    });
  }

  const codeHash = createHash('sha256')
    .update(code.toLowerCase())
    .digest('hex');

  const result = await pool.query<{
    roomId: string;
    role: 'host' | 'guest';
    accessExpiresAt: Date;
  }>(
    `SELECT room_id AS "roomId",
            role,
            access_expires_at AS "accessExpiresAt"
     FROM memberships
     WHERE session_token_hash = $1
       AND access_expires_at > statement_timestamp()`,
    [codeHash],
  );

  const membership = result.rows[0];

  if (!membership) {
    return reply.code(401).send({
      message: 'This private access code is invalid or has expired.',
    });
  }

  return membership;
});

// GET /rooms/:roomId

app.get<{ Params: { roomId: string } }>('/rooms/:roomId', {
  schema: {
    params: {
      type: 'object',
      required: ['roomId'],
      properties: {
        roomId: { type: 'string', format: 'uuid' },
      },
    },
  },
}, async (request, reply) => {
  const token = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!token) {
    return reply.code(401).send({ message: 'A room session token is required.' });
  }

  const tokenHash = createHash('sha256').update(token.toLowerCase()).digest('hex');

  const result = await pool.query(
    `SELECT r.id AS "roomId",
            r.question,
            r.participant_limit AS "participantLimit",
            r.nominations_close_at AS "nominationsCloseAt",
            r.voting_closes_at AS "votingClosesAt",
            m.role,
            b.nomination_id AS "myNominationId",
            (SELECT count(*)::int
             FROM memberships
             WHERE room_id = r.id) AS "joinedCount",
            CASE
              WHEN statement_timestamp() < r.nominations_close_at THEN 'nominations'
              WHEN statement_timestamp() < r.voting_closes_at THEN 'voting'
              ELSE 'results'
            END AS phase
     FROM rooms AS r
     JOIN memberships AS m ON m.room_id = r.id
     LEFT JOIN ballots AS b ON b.membership_id = m.id
     WHERE r.id = $1 AND m.session_token_hash = $2
     AND m.access_expires_at > statement_timestamp()`,
     
    [request.params.roomId, tokenHash],
  );

  const room = result.rows[0];

  if (!room) {
    return reply.code(401).send({ message: 'Invalid room session.' });
  }

  return {
    ...room,
    availableSlots: room.participantLimit - room.joinedCount,
    canJoin: room.phase === 'nominations' &&
      room.joinedCount < room.participantLimit,
  };
});

// POST /rooms/:roomId/nominations

app.post<{
  Params: { roomId: string };
  Body: { title: string };
}>('/rooms/:roomId/nominations', {
  schema: {
    params: {
      type: 'object',
      required: ['roomId'],
      properties: {
        roomId: { type: 'string', format: 'uuid' },
      },
    },
    body: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 120 },
      },
    },
  },
}, async (request, reply) => {
  const token = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!token) {
    return reply.code(401).send({ message: 'A room session token is required.' });
  }

  const title = request.body.title.trim();

  if (!title) {
    return reply.code(400).send({ message: 'Enter a nomination title.' });
  }

  const tokenHash = createHash('sha256').update(token.toLowerCase()).digest('hex');

  const result = await pool.query<{
    id: string | null;
    title: string | null;
  }>(
    `WITH member AS (
      SELECT m.id, m.access_expires_at, r.nominations_close_at
      FROM memberships AS m
      JOIN rooms AS r ON r.id = m.room_id
      WHERE r.id = $1
        AND m.session_token_hash = $2
        AND m.access_expires_at > clock_timestamp()
    ), saved_nomination AS (
    INSERT INTO nominations (membership_id, title)
    SELECT id, $3
    FROM member
    WHERE nominations_close_at > clock_timestamp()
      AND access_expires_at > clock_timestamp()
    ON CONFLICT (membership_id) DO UPDATE
    SET title = EXCLUDED.title
    WHERE clock_timestamp() < (SELECT nominations_close_at FROM member)
      AND clock_timestamp() < (SELECT access_expires_at FROM member)
    RETURNING id, title
    )
    SELECT n.id, n.title
    FROM member
    LEFT JOIN saved_nomination AS n ON true`,
    [request.params.roomId, tokenHash, title],
  );

  const nomination = result.rows[0];

  if (!nomination) {
    return reply.code(401).send({ message: 'Invalid room session.' });
  }

  if (!nomination.id) {
    return reply.code(409).send({ message: 'Nominations have closed.' });
  }

  return reply.code(201).send(nomination);
});

// GET /rooms/:roomId/nominations

app.get<{ Params: { roomId: string } }>('/rooms/:roomId/nominations', {
  schema: {
    params: {
      type: 'object',
      required: ['roomId'],
      properties: {
        roomId: { type: 'string', format: 'uuid' },
      },
    },
  },
}, async (request, reply) => {
  const token = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!token) {
    return reply.code(401).send({
      message: 'A room session token is required.',
    });
  }

  const tokenHash = createHash('sha256').update(token.toLowerCase()).digest('hex');

  const result = await pool.query<{
    nominations: { id: string; title: string }[];
  }>(
    `SELECT COALESCE(
       (
         SELECT json_agg(
           json_build_object('id', n.id, 'title', n.title)
           ORDER BY n.created_at, n.id
         )
         FROM nominations AS n
         JOIN memberships AS author ON author.id = n.membership_id
         WHERE author.room_id = viewer.room_id
       ),
       '[]'::json
     ) AS nominations
     FROM memberships AS viewer
     WHERE viewer.room_id = $1
       AND viewer.session_token_hash = $2
       AND viewer.access_expires_at > statement_timestamp()`,
    [request.params.roomId, tokenHash],
  );

  const roomList = result.rows[0];

  if (!roomList) {
    return reply.code(401).send({ message: 'Invalid room session.' });
  }

  return roomList;
});

// PUT /rooms/:roomId/ballot

app.put<{
  Params: { roomId: string };
  Body: { nominationId: string };
}>('/rooms/:roomId/ballot', {
  schema: {
    params: {
      type: 'object',
      required: ['roomId'],
      properties: {
        roomId: { type: 'string', format: 'uuid' },
      },
    },
    body: {
      type: 'object',
      required: ['nominationId'],
      properties: {
        nominationId: { type: 'string', format: 'uuid' },
      },
    },
  },
}, async (request, reply) => {
  const token = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!token) {
    return reply.code(401).send({
      message: 'A room session token is required.',
    });
  }

  const tokenHash = createHash('sha256').update(token.toLowerCase()).digest('hex');

  const result = await pool.query<{
    choiceExists: boolean;
    nominationId: string | null;
  }>(
    `WITH voter AS (
       SELECT m.id, m.room_id, r.nominations_close_at, r.voting_closes_at, m.access_expires_at
       FROM memberships AS m
       JOIN rooms AS r ON r.id = m.room_id
       WHERE m.room_id = $1 AND m.session_token_hash = $2
       AND m.access_expires_at > statement_timestamp()
     ), choice AS (
       SELECT n.id
       FROM nominations AS n
       JOIN memberships AS author ON author.id = n.membership_id
       JOIN voter ON voter.room_id = author.room_id
       WHERE n.id = $3
     ), saved_ballot AS (
       INSERT INTO ballots (membership_id, nomination_id)
       SELECT voter.id, choice.id
       FROM voter
       CROSS JOIN choice
       WHERE voter.nominations_close_at <= statement_timestamp()
         AND voter.voting_closes_at > clock_timestamp()
         AND voter.access_expires_at > clock_timestamp()
       ON CONFLICT (membership_id) DO UPDATE
       SET nomination_id = EXCLUDED.nomination_id,
           updated_at = clock_timestamp()
       WHERE clock_timestamp() < (SELECT voting_closes_at FROM voter)
         AND clock_timestamp() < (SELECT access_expires_at FROM voter)
       RETURNING nomination_id
     )
     SELECT EXISTS (SELECT 1 FROM choice) AS "choiceExists",
            sb.nomination_id AS "nominationId"
     FROM voter
     LEFT JOIN saved_ballot AS sb ON true`,
    [request.params.roomId, tokenHash, request.body.nominationId],
  );

  const ballot = result.rows[0];

  if (!ballot) {
    return reply.code(401).send({ message: 'Invalid room session.' });
  }

  if (!ballot.choiceExists) {
    return reply.code(404).send({
      message: 'That nomination was not found in this room.',
    });
  }

  if (!ballot.nominationId) {
    return reply.code(409).send({ message: 'Voting is not open.' });
  }

  return { nominationId: ballot.nominationId };
});

// GET /rooms/:roomId/results

type NominationTally = {
  id: string;
  title: string;
  voteCount: number;
};

app.get<{ Params: { roomId: string } }>('/rooms/:roomId/results', {
  schema: {
    params: {
      type: 'object',
      required: ['roomId'],
      properties: {
        roomId: { type: 'string', format: 'uuid' },
      },
    },
  },
}, async (request, reply) => {
  const token = /^Bearer ([0-9a-f]{64})$/i
    .exec(request.headers.authorization ?? '')?.[1];

  if (!token) {
    return reply.code(401).send({
      message: 'A room session token is required.',
    });
  }

  const tokenHash = createHash('sha256').update(token.toLowerCase()).digest('hex');

  const result = await pool.query<{
    votingClosed: boolean;
    nominations: NominationTally[];
  }>(
    `WITH viewer AS (
       SELECT r.id AS room_id,
              r.voting_closes_at <= statement_timestamp() AS voting_closed
       FROM rooms AS r
       JOIN memberships AS m ON m.room_id = r.id
       WHERE r.id = $1 AND m.session_token_hash = $2
       AND m.access_expires_at > statement_timestamp()
     ), tallies AS (
       SELECT n.id, n.title, count(b.membership_id)::int AS vote_count
       FROM viewer AS v
       JOIN memberships AS author ON author.room_id = v.room_id
       JOIN nominations AS n ON n.membership_id = author.id
       LEFT JOIN ballots AS b ON b.nomination_id = n.id
       WHERE v.voting_closed
       GROUP BY n.id, n.title
     )
     SELECT v.voting_closed AS "votingClosed",
            COALESCE((
              SELECT json_agg(
                json_build_object('id', id, 'title', title, 'voteCount', vote_count)
                ORDER BY vote_count DESC, title, id
              )
              FROM tallies
            ), '[]'::json) AS nominations
     FROM viewer AS v`,
    [request.params.roomId, tokenHash],
  );

  const room = result.rows[0];

  if (!room) {
    return reply.code(401).send({ message: 'Invalid room session.' });
  }

  if (!room.votingClosed) {
    return reply.code(409).send({
      message: 'Results are available after voting closes.',
    });
  }

  const totalVotes = room.nominations.reduce(
    (total, nomination) => total + nomination.voteCount,
    0,
  );
  const highestCount = room.nominations[0]?.voteCount ?? 0;
  const winners = totalVotes === 0
    ? []
    : room.nominations.filter((nomination) => nomination.voteCount === highestCount);

  return {
    roomId: request.params.roomId,
    totalVotes,
    outcome: totalVotes === 0 ? 'no_votes' : winners.length > 1 ? 'tie' : 'winner',
    winners,
    nominations: room.nominations,
  };
});

// Listen

app.listen({
  host: process.env.API_HOST ?? '127.0.0.1',
  port: Number(process.env.API_PORT ?? '3000'),
}).catch((error) => {
  app.log.error(error);
  process.exitCode = 1;
});







