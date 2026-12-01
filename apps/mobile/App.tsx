import { useState } from 'react';
import { Button, ScrollView, Share, StyleSheet, Text, TextInput, View, Pressable, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import JoinVote from './JoinVote';
import VoteRoom from './VoteRoom';
import OpenRoom from './OpenRoom';

type CreatedRoom = {
  roomId: string;
  participantLimit: number;
  joinedCount: number;
  inviteCode: string;
  hostToken: string;
  accessExpiresAt: string;
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export default function App() {
  const [question, setQuestion] = useState('');
  const [hostName, setHostName] = useState('');
  const [limit, setLimit] = useState('5');
  const [nominationMinutes, setNominationMinutes] = useState('10');
  const [votingMinutes, setVotingMinutes] = useState('30');
  const [room, setRoom] = useState<Omit<CreatedRoom, 'hostToken'> | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showOpen, setShowOpen] = useState(false);
  const [privateCode, setPrivateCode] = useState('');

  async function createRoom() {
    setError('');

    if (!apiUrl) {
      setError('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.local.');
      return;
    }

    const participantLimit = Number(limit);
    const nominationDuration = Number(nominationMinutes);
    const votingDuration = Number(votingMinutes);

    if (!question.trim() || !hostName.trim()) {
      setError('Enter a question and your name.');
      return;
    }

    if (
      !Number.isInteger(participantLimit) || participantLimit < 2 ||
      !Number.isInteger(nominationDuration) || nominationDuration < 1 ||
      !Number.isInteger(votingDuration) || votingDuration < 1
    ) {
      setError('Enter at least 2 participants and at least 1 minute for each phase.');
      return;
    }

    setSaving(true);

    try {
      const nominationsEnd = Date.now() + nominationDuration * 60_000;
      const votingEnd = nominationsEnd + votingDuration * 60_000;

      const response = await fetch(`${apiUrl}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: question.trim(),
          hostName: hostName.trim(),
          participantLimit,
          nominationsCloseAt: new Date(nominationsEnd).toISOString(),
          votingClosesAt: new Date(votingEnd).toISOString(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? `Could not create the room (HTTP ${response.status}).`);
        return;
      }

      const { hostToken, ...createdRoom } = data as CreatedRoom;
      setPrivateCode(hostToken);

      try {
        await SecureStore.setItemAsync(`host.${createdRoom.roomId}`, hostToken);
      } catch {
        setError('Room created, but this phone could not save your host session.');
      }

      setRoom(createdRoom);
    } catch {
      setError('Could not complete the request. Check that Fastify is running and reachable.');
    } finally {
      setSaving(false);
    }
  } // createRoom ends here

  if (showOpen) {
  return <OpenRoom onBack={() => setShowOpen(false)} />;
  }

  if (showJoin) {
    return (
      <JoinVote
        onBack={() => {
          setRoom(null);
          setQuestion('');
          setError('');
          setShowJoin(false);
        }}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
  <Text style={styles.brand}>GroupVote</Text>
  {!room ? (
    <Text accessibilityRole="header" style={styles.heading}>
      Create a vote
    </Text>
  ) : null}
</View>

      {room ? (
        <View style={styles.form}>
          <VoteRoom
  key={room.roomId}
  roomId={room.roomId}
  role="host"
  privateCode={privateCode}
  accessExpiresAt={room.accessExpiresAt}
  inviteCode={room.inviteCode}
  onShareInvite={async () => {
    setError('');

    try {
      await Share.share({
        message: `Join my GroupVote room. Code: ${room.inviteCode}`,
      });
    } catch {
      setError('Could not open sharing. You can copy the invite code in the room.');
    }
  }}
/>

<Pressable
  accessibilityRole="button"
  style={styles.secondaryButton}
  onPress={() => {
    setRoom(null);
    setPrivateCode('');
    setQuestion('');
    setError('');
  }}
>
  <Text style={styles.secondaryButtonText}>Create another vote</Text>
</Pressable>
        </View>
      ) : (
        <View style={styles.form}>
  <Text style={styles.label}>Vote question</Text>
  <TextInput
    accessibilityLabel="Vote question"
    style={styles.input}
    placeholder="Where should we eat?"
    placeholderTextColor="#64748B"
    value={question}
    onChangeText={setQuestion}
    maxLength={200}
  />

  <Text style={styles.label}>Your name</Text>
  <TextInput
    accessibilityLabel="Your name"
    style={styles.input}
    placeholder="Kenneth"
    placeholderTextColor="#64748B"
    value={hostName}
    onChangeText={setHostName}
    maxLength={60}
  />

  <Text style={styles.label}>Participant limit (including you)</Text>
  <TextInput
    accessibilityLabel="Participant limit, including you"
    style={styles.input}
    value={limit}
    onChangeText={setLimit}
    keyboardType="number-pad"
  />

  <Text style={styles.label}>Nomination duration (minutes)</Text>
  <TextInput
    accessibilityLabel="Nomination duration in minutes"
    style={styles.input}
    value={nominationMinutes}
    onChangeText={setNominationMinutes}
    keyboardType="number-pad"
  />

  <Text style={styles.label}>Voting duration (minutes)</Text>
  <TextInput
    accessibilityLabel="Voting duration in minutes"
    style={styles.input}
    value={votingMinutes}
    onChangeText={setVotingMinutes}
    keyboardType="number-pad"
  />

  <Pressable
  accessibilityRole="button"
  accessibilityState={{ disabled: saving, busy: saving }}
  disabled={saving}
  onPress={createRoom}
  style={({ pressed }) => [
    styles.primaryButton,
    (pressed || saving) && styles.dimmedButton,
  ]}
>
  <Text style={styles.primaryButtonText}>
    {saving ? 'Creating…' : 'Create vote'}
  </Text>
</Pressable>

<View style={styles.roomActions}>
  <Pressable
    accessibilityRole="button"
    disabled={saving}
    onPress={() => {
      setError('');
      setShowJoin(true);
    }}
    style={styles.secondaryButton}
  >
    <Text style={styles.secondaryButtonText}>Join a vote</Text>
  </Pressable>

  <Pressable
    accessibilityRole="button"
    disabled={saving}
    onPress={() => {
      setError('');
      setShowOpen(true);
    }}
    style={styles.secondaryButton}
  >
    <Text style={styles.secondaryButtonText}>
      Open with private access code
    </Text>
  </Pressable>
</View>

  </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#FFF5EA',
    paddingHorizontal: 24,
    paddingTop: 72,
    paddingBottom: 32,
    gap: 22,
  },
  header: { gap: 8 },
  brand: { color: '#8E2C21', fontSize: 16, fontWeight: '700' },
  heading: {
    color: '#281A16',
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
    fontSize: 36,
    fontWeight: '700',
  },
  form: { gap: 10 },
  label: { color: '#281A16', fontSize: 16, fontWeight: '600' },
  input: {
    minHeight: 48,
    color: '#281A16',
    backgroundColor: '#FFF9F2',
    borderColor: '#DCC8BC',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 6,
    fontSize: 16,
  },
  primaryButton: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#B83A2D',
    borderRadius: 12,
    padding: 14,
    marginTop: 4,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  dimmedButton: { opacity: 0.7 },
  roomActions: {
    borderTopWidth: 1,
    borderTopColor: '#DCC8BC',
    marginTop: 8,
    paddingTop: 4,
  },
  secondaryButton: {
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
  },
  secondaryButtonText: {
    color: '#8E2C21',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  inviteCode: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace' }),
  fontSize: 10,
  fontWeight: '600',
  letterSpacing: 1,
  paddingHorizontal: 12,
  paddingVertical: 10,
  backgroundColor: '#FFF9F2',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 8,
},
  error: { color: '#A32424' },
});