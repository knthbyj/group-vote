import { useState } from 'react';
import { Button, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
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
      <Text style={styles.heading}>{room ? 'Your vote room' : 'Create vote'}</Text>

      {room ? (
        <View style={styles.form}>
          <VoteRoom key={room.roomId} roomId={room.roomId} role="host" />
          {privateCode ? (
                          <>
                          <Text style={styles.text}>
                              Private access code. Save it somewhere only you can access.
                          </Text>
                          <Text selectable style={styles.text}>{privateCode}</Text>
                          <Text style={styles.text}>
                              Expires {new Date(room.accessExpiresAt).toLocaleString()}
                          </Text>
                          </>
                      ) : null}
          <Text selectable>Invite code: {room.inviteCode}</Text>
          <Button
            title="Share invite code"
            onPress={async () => {
              try {
                await Share.share({ message: `Join my GroupVote room. Code: ${room.inviteCode}` });
              } catch {
                setError('Could not open sharing. You can copy the invite code above.');
              }
            }}
          />
          <Button
            title="Create another vote"
            onPress={() => {
              setRoom(null);
              setPrivateCode('');
              setQuestion('');
              setError('');
              
            }}
          />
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

  <Button
    title={saving ? 'Creating…' : 'Create vote'}
    onPress={createRoom}
    disabled={saving}
  />
  <Button 
    title="Join an existing vote" 
    disabled={saving}
    onPress={() => setShowJoin(true)} 
  />
  <Button
    title="Open with private access code"
    disabled={saving}
    onPress={() => {
      setRoom(null);
      setError('');
      setShowOpen(true);
    }}
  />

  </View>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    paddingTop: 72,
    paddingBottom: 32,
    gap: 20,
  },
  heading: {
    color: '#0F172A',
    fontSize: 28,
    fontWeight: 'bold',
  },
  form: { gap: 10 },
  label: {
    color: '#0F172A',
    fontSize: 16,
    fontWeight: '600',
  },
  input: {
    color: '#0F172A',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#94A3B8',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  text: { color: '#0F172A', fontSize: 16 },
  error: { color: '#A32424' },
});