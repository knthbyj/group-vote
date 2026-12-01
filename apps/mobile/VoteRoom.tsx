import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import NominationForm from './NominationForm';

type RoomStatus = {
  question: string;
  joinedCount: number;
  participantLimit: number;
  phase: 'nominations' | 'voting' | 'results';
  myNominationId?: string | null;
  votingClosesAt: string;
  canJoin: boolean;
  privateCode?: string;
  accessExpiresAt?: string;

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
  privateCode,
  accessExpiresAt,
  inviteCode,
  onShareInvite,
}: {
  roomId: string;
  role: 'host' | 'guest';
  privateCode?: string;
  accessExpiresAt?: string;
  inviteCode?: string;
  onShareInvite?: () => void;
}) {
  const [room, setRoom] = useState<RoomStatus | null>(null);
  const [options, setOptions] = useState<Nomination[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState('');
  const [voteError, setVoteError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<VoteResults | null>(null);
  const [accessExpanded, setAccessExpanded] = useState(false);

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

        if (response.status === 401) {
          if (active) {
            setRoom(null);
            setOptions(null);
            setResults(null);
            loadedOptions = false;
            loadedResults = false;
          }

          throw new Error('This private access code is invalid or has expired.');
        }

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
  const voteDisabled = !selection || submitting || selection === currentChoice;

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
          {room.phase === 'nominations' ? (
            <NominationForm
              roomId={roomId}
              role={role}
              participantSummary={`${room.joinedCount} of ${room.participantLimit} joined`}
            />
          ) : (
            <Text
                accessibilityRole="header"
                style={room.phase === 'voting' ? styles.paperQuestion : styles.question}
            >
                {room.question}
            </Text>
          )}

          {room.phase === 'voting' ? (
            <View style={styles.ballot}>
                <Text style={styles.paperMeta}>
                    Voting open · Closes{' '}
                    {new Date(room.votingClosesAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                    })}
                </Text>

                {options === null && !refreshError ? (
                    <Text style={styles.text}>Loading ballot…</Text>
                ) : null}

                {options?.length === 0 ? (
                    <Text style={styles.text}>No options were nominated.</Text>
                ) : null}

                {options?.length ? (
                <>
                    <View accessibilityRole="radiogroup" style={styles.paperOptions}>
                        {options.map((option) => {
                            const checked = selection === option.id;

                            return (
                            <Pressable
                                key={option.id}
                                accessibilityRole="radio"
                                accessibilityLabel={option.title}
                                accessibilityState={{ checked, disabled: submitting }}
                                disabled={submitting}
                                onPress={() => {
                                setSelectedId(option.id);
                                setVoteError('');
                                }}
                                style={[styles.paperOption, checked && styles.paperOptionChecked]}
                            >
                                <View style={[styles.radio, checked && styles.radioChecked]}>
                                    {checked ? <View style={styles.radioDot} /> : null}
                                </View>
                                <Text style={styles.paperOptionTitle}>{option.title}</Text>
                            </Pressable>
                        );
                    })}
                    </View>

                    <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: voteDisabled, busy: submitting }}
                        disabled={voteDisabled}
                        onPress={castVote}
                        style={({ pressed }) => [
                            styles.paperButton,
                            voteDisabled && styles.paperButtonDisabled,
                            pressed && styles.paperButtonPressed,
                        ]}
                    >
                    <Text style={styles.paperButtonText}>
                        {submitting ? 'Saving…' : currentChoice ? 'Update vote' : 'Cast vote'}
                    </Text>
                    </Pressable>
                </>
    ) : null}

        {savedChoice ? (
        <Text style={styles.text}>Your saved vote is {savedChoice.title}.</Text>
        ) : null}
        {voteError ? <Text style={styles.error}>{voteError}</Text> : null}
    </View>
    ) : null}

          {room.phase === 'results' ? (
  <View style={styles.resultsPanel}>
    <Text accessibilityRole="header" style={styles.resultHeading}>
      Results
    </Text>

    {results ? (
      <>
        <View style={styles.outcomeCard}>
          <Text style={styles.outcomeLabel}>
            {results.outcome === 'winner'
              ? 'Winner'
              : results.outcome === 'tie'
                ? 'Tie'
                : 'No votes cast'}
          </Text>

{results.winners.length > 0 ? (
  <View style={styles.outcomeWinnerRow}>
    <Text style={[styles.outcomeTitle, styles.outcomeWinnerName]}>
      {results.winners.map((winner) => winner.title).join(', ')}
    </Text>

    {results.outcome === 'winner' && results.winners[0] ? (
      <Text style={styles.resultMeta}>
        {results.winners[0].voteCount}{' '}
        {results.winners[0].voteCount === 1 ? 'vote' : 'votes'}
      </Text>
    ) : null}
  </View>
) : null}

          
        </View>

        {(results.nominations.length > 1 || results.outcome !== 'winner')
        ? results.nominations.map((option) => {
          const isWinner = results.winners.some((winner) => winner.id === option.id);

          return (
            <View
              key={option.id}
              style={[styles.resultRow, isWinner && styles.resultRowWinner]}
            >
              <Text style={styles.resultOption}>{option.title}</Text>
              <Text style={styles.resultMeta}>
                {option.voteCount} {option.voteCount === 1 ? 'vote' : 'votes'}
              </Text>
            </View>
          );
        })
        : null}
        <View style={styles.resultDivider} />
        <Text style={styles.resultParticipation}>
            {results.totalVotes} of {room.joinedCount} voted
          </Text>
      </>
    ) : !refreshError ? (
      <Text style={styles.text}>Loading results…</Text>
    ) : null}
  </View>
) : null}

{role === 'host' && room.canJoin && inviteCode && onShareInvite ? (
  <View style={styles.invitePanel}>
    <Text selectable style={styles.inviteCode}>
      Invite code: {inviteCode}
    </Text>

    <Pressable
      accessibilityRole="button"
      onPress={onShareInvite}
      style={styles.roomAccessButton}
    >
      <Text style={styles.shareInviteButton}>Share invite code</Text>
    </Pressable>
  </View>
) : null}

{privateCode && accessExpiresAt ? (
  <View style={styles.roomAccess}>
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: accessExpanded }}
      onPress={() => setAccessExpanded((expanded) => !expanded)}
      style={styles.roomAccessButton}
    >
      <Text style={styles.roomAccessLabel}>Room access</Text>
      <Text style={styles.paperMeta}>
        {accessExpanded ? 'Hide' : 'Show'}
      </Text>
    </Pressable>

    {accessExpanded ? (
      <View style={styles.privateAccessDetails}>
        <Text style={styles.paperMeta}>Private access code</Text>
        <Text selectable style={styles.privateAccessCode}>
          {privateCode}
        </Text>
        <Text style={styles.resultMeta}>
          Expires{' '}
          {new Date(accessExpiresAt).toLocaleString('en-SG', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          })}
        </Text>
      </View>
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
  ballot: { gap: 14 },
paperQuestion: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
  fontSize: 36,
  fontWeight: '700',
},
paperMeta: { color: '#694C41', fontSize: 15, fontWeight: '600' },
paperOptions: { gap: 10 },
paperOption: {
  minHeight: 58,
  flexDirection: 'row',
  alignItems: 'center',
  gap: 12,
  paddingHorizontal: 16,
  paddingVertical: 12,
  backgroundColor: '#FFF9F2',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 12,
},
paperOptionChecked: { backgroundColor: '#F9DCD3', borderColor: '#B83A2D' },
paperOptionTitle: { flex: 1, color: '#281A16', fontSize: 17, fontWeight: '600' },
radio: {
  width: 22,
  height: 22,
  borderRadius: 11,
  borderWidth: 2,
  borderColor: '#765B50',
  alignItems: 'center',
  justifyContent: 'center',
},
radioChecked: { borderColor: '#B83A2D' },
radioDot: {
  width: 10,
  height: 10,
  borderRadius: 5,
  backgroundColor: '#B83A2D',
},
paperButton: {
  minHeight: 52,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 14,
  backgroundColor: '#B83A2D',
  borderRadius: 12,
},
paperButtonDisabled: { backgroundColor: '#765B50' },
paperButtonPressed: { opacity: 0.85 },
paperButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
resultHeading: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
  fontSize: 26,
  fontWeight: '700',
},

outcomeLabel: { color: '#8E2C21', fontSize: 15, fontWeight: '700' },
outcomeTitle: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
  fontSize: 30,
  fontWeight: '700',
},
resultMeta: { color: '#694C41', fontSize: 15 },
resultRow: {
  flexDirection: 'row',
  alignItems: 'center',
  gap: 12,
  padding: 14,
  backgroundColor: '#FFF9F2',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 12,
},
resultRowWinner: { backgroundColor: '#F9DCD3', borderColor: '#B83A2D' },
resultOption: { flex: 1, color: '#281A16', fontSize: 16, fontWeight: '600' },
resultsPanel: {
  gap: 12,
  padding: 16,
  backgroundColor: '#FFF5EA',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 16,
},
outcomeCard: {
  gap: 6,
  padding: 18,
  backgroundColor: '#F9DCD3',
  borderColor: '#D99B8D',
  borderWidth: 1,
  borderRadius: 12,
},
outcomeWinnerRow: {
  flexDirection: 'row',
  alignItems: 'baseline',
  gap: 12,
},
outcomeWinnerName: {
  flex: 1,
},
resultParticipation: {
  color: '#694C41',
  fontSize: 15,
  textAlign: 'center',
  marginTop: 3,
  width: '100%',
},
resultDivider: {
  height: 1,
  backgroundColor: '#DCC8BC',
  width: '100%',
  marginTop: 0,
  marginBottom: 0,
},
roomAccess: {
  gap: 8,
  borderTopWidth: 1,
  borderTopColor: '#DCC8BC',
  marginTop: 8,
},
roomAccessButton: {
  minHeight: 48,
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
},
roomAccessLabel: {
  color: '#8E2C21',
  fontSize: 16,
  fontWeight: '600',
},
invitePanel: {
  gap: 0,
  paddingHorizontal: 14,
  paddingTop: 12,
  paddingBottom: 4,
  backgroundColor: '#FFF9F2',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 12,
},
shareInviteButton: {
  paddingHorizontal: 12,
  minHeight: 0,
  color: '#8E2C21',
  fontSize: 16,
  fontWeight: '600',
  justifyContent: 'center',
},
inviteCode: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
  fontSize: 13,
  fontWeight: '600',
  letterSpacing: 1,
  paddingHorizontal: 12,
  paddingVertical: 10,
  backgroundColor: '#FFF9F2',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 8,
},
privateAccessDetails: {
  gap: 6,
  padding: 12,
  backgroundColor: '#FFF9F2',
  borderWidth: 1,
  borderColor: '#DCC8BC',
  borderRadius: 12,
},
privateAccessCode: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
  fontSize: 14,
  lineHeight: 21,
},
});