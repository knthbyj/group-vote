import { useEffect, useState } from 'react';
import { Button, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import NominationForm from './NominationForm';

type RoomStatus = {
  question: string;
  joinedCount: number;
  participantLimit: number;
  phase: 'nominations' | 'voting' | 'results';
  myNominationId?: string | null;
};

type Nomination = {
  id: string;
  title: string;
};

type ResultOption = Nomination & { voteCount: number };

type VoteResults = {
  totalVotes: number;
  outcome: 'winner' | 'tie' | 'no_votes';
  winners: ResultOption[];
  nominations: ResultOption[];
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export default function VoteRoom({
  roomId,
  role,
}: {
  roomId: string;
  role: 'host' | 'guest';
}) {
  const [room, setRoom] = useState<RoomStatus | null>(null);
  const [options, setOptions] = useState<Nomination[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState('');
  const [voteError, setVoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<VoteResults | null>(null);

  useEffect(() => {
    let active = true;
    let loadedOptions = false;
    let loadedResults = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function refreshRoom() {
      try {
        if (!apiUrl) {
          throw new Error('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.local.');
        }

        const token = await SecureStore.getItemAsync(`${role}.${roomId}`);
        if (!token) {
          throw new Error('This phone has no saved session for this room.');
        }

        const headers = { Authorization: `Bearer ${token}` };
        const response = await fetch(`${apiUrl}/rooms/${roomId}`, { headers });

        if (!response.ok) {
          throw new Error(`Could not load the room (HTTP ${response.status}).`);
        }

        const status: RoomStatus = await response.json();
        if (!active) return;

        setRoom(status);

        if (status.phase === 'voting' && !loadedOptions) {
          const response = await fetch(
            `${apiUrl}/rooms/${roomId}/nominations`,
            { headers },
          );

          if (response.status === 401 && active) {
            setRoom(null);
            setResults(null);
          }

          if (!response.ok) {
            throw new Error(`Could not load the ballot (HTTP ${response.status}).`);
          }

          const data: { nominations: Nomination[] } = await response.json();
          if (!active) return;

          setOptions(data.nominations);
          loadedOptions = true;
        }

        if (status.phase === 'results' && !loadedResults) {
            const resultsResponse = await fetch(`${apiUrl}/rooms/${roomId}/results`, {
            headers,
            });

            if (!resultsResponse.ok) {
                throw new Error(`Could not load results (HTTP ${resultsResponse.status}).`);
            }

            const data: VoteResults = await resultsResponse.json();
            if (!active) return;

            setResults(data);
            loadedResults = true;
        }

        setRefreshError('');
      } catch (error) {
        if (active) {
          setRefreshError(
            error instanceof Error ? error.message : 'Could not refresh the room.',
          );
        }
      } finally {
        if (active) {
          timer = setTimeout(refreshRoom, 5000);
        }
      }
    }

    void refreshRoom();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [roomId, role]);

  const currentChoice = savedId ?? room?.myNominationId;
  const selection = selectedId ?? currentChoice;

  async function castVote() {
    if (!apiUrl || !selection || submitting || room?.phase !== 'voting') return;

    setSubmitting(true);
    setVoteError('');

    try {
      const token = await SecureStore.getItemAsync(`${role}.${roomId}`);
      if (!token) {
        throw new Error('This phone has no saved session for this room.');
      }

      const response = await fetch(`${apiUrl}/rooms/${roomId}/ballot`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ nominationId: selection }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message ?? `Could not save your vote (HTTP ${response.status}).`);
      }

      setSavedId(data.nominationId);
    } catch (error) {
      setVoteError(error instanceof Error ? error.message : 'Could not save your vote.');
    } finally {
      setSubmitting(false);
    }
  }

  const savedChoice = options?.find((option) => option.id === currentChoice);

  return (
    <View style={styles.section}>
      {refreshError ? <Text style={styles.error}>{refreshError}</Text> : null}
      {!room && !refreshError ? <Text style={styles.text}>Loading room…</Text> : null}

      {room ? (
        <>
          <Text style={styles.text}>{room.joinedCount}/{room.participantLimit} joined</Text>

          {room.phase === 'nominations' ? (
            <NominationForm roomId={roomId} role={role} />
          ) : (
            <Text style={styles.question}>{room.question}</Text>
          )}

          {room.phase === 'voting' ? (
            <>
              <Text style={styles.text}>Choose one option</Text>

              {options === null ? <Text style={styles.text}>Loading ballot…</Text> : null}
              {options?.length === 0 ? (
                <Text style={styles.text}>No options were nominated.</Text>
              ) : null}

              {options?.map((option) => (
                <Button
                  key={option.id}
                  title={selection === option.id ? `✓ ${option.title}` : option.title}
                  onPress={() => {
                    setSelectedId(option.id);
                    setVoteError('');
                  }}
                  disabled={submitting}
                />
              ))}

              {options?.length ? (
                <Button
                  title={submitting ? 'Saving…' : currentChoice ? 'Update vote' : 'Cast vote'}
                  onPress={castVote}
                  disabled={!selection || submitting || selection === currentChoice}
                />
              ) : null}

              {savedChoice ? (
                <Text style={styles.text}>Your saved vote is {savedChoice.title}.</Text>
              ) : null}
              {voteError ? <Text style={styles.error}>{voteError}</Text> : null}
            </>
          ) : null}

          {room.phase === 'results' ? (
            <View style={styles.section}>
                <Text style={styles.question}>Results</Text>

                {results ? (
                    <>
                        {results.outcome === 'winner' ? (
                        <Text style={styles.text}>Winner: {results.winners[0]?.title}</Text>
                        ) : null}

                        {results.outcome === 'tie' ? (
                        <Text style={styles.text}>
                            Tie: {results.winners.map((winner) => winner.title).join(', ')}
                        </Text>
                        ) : null}

                        {results.outcome === 'no_votes' ? (
                        <Text style={styles.text}>No votes cast.</Text>
                        ) : null}

                        <Text style={styles.text}>Total votes: {results.totalVotes}</Text>

                        {results.nominations.map((option) => (
                        <Text key={option.id} style={styles.text}>
                            {option.title} — {option.voteCount}{' '}
                            {option.voteCount === 1 ? 'vote' : 'votes'}
                        </Text>
                        ))}
                    </>
                ) : !refreshError ? (
                    <Text style={styles.text}>Loading results…</Text>
                ) : null}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12 },
  question: { color: '#0F172A', fontSize: 22, fontWeight: '700' },
  text: { color: '#0F172A', fontSize: 16 },
  error: { color: '#A32424' },
});