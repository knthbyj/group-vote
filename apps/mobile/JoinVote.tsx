import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import VoteRoom from './VoteRoom';


type JoinedRoom = {
  roomId: string;
  participantLimit: number;
  joinedCount: number;
  guestToken: string;
  accessExpiresAt: string;
};

export default function JoinVote({ onBack }: { onBack: () => void }) {
  const [inviteCode, setInviteCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [room, setRoom] = useState<Omit<JoinedRoom, 'guestToken'> | null>(null);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);
  const [privateCode, setPrivateCode] = useState('');

  async function joinRoom() {
  if (joining) return;

  setError('');
  const code = inviteCode.trim().toLowerCase();
  const name = displayName.trim();
  const apiUrl = process.env.EXPO_PUBLIC_API_URL;

  if (!apiUrl) {
    setError('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.local.');
    return;
  }

  const isInviteCode = /^[0-9a-f]{16}$/.test(code);
  const isRoomId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(code);

  if (!isInviteCode && !isRoomId) {
    setError('Enter a 16-character invite code or a room ID.');
    return;
  }

  setJoining(true);

  try {
    const savedRoomId = isRoomId
      ? code
      : await SecureStore.getItemAsync(`guest-invite.${code}`);

    if (savedRoomId) {
      const token = await SecureStore.getItemAsync(`guest.${savedRoomId}`);

      if (!token) {
        setError('No saved guest session for this room on this phone.');
        return;
      }

      const response = await fetch(`${apiUrl}/rooms/${savedRoomId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!response.ok) {
        setError(
          response.status === 401
            ? 'This saved session is no longer valid.'
            : `Could not reopen the room (HTTP ${response.status}).`,
        );
        return;
      }

      const savedRoom: Omit<JoinedRoom, 'guestToken'> = await response.json();
      setRoom(savedRoom);
      return;
    }

    if (!name) {
      setError('Enter your name to join this vote.');
      return;
    }

    const response = await fetch(`${apiUrl}/rooms/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ inviteCode: code, displayName: name }),
    });

    const data = await response.json();

    if (!response.ok) {
      setError(data.message ?? `Could not join (HTTP ${response.status}).`);
      return;
    }

    const { guestToken, ...joinedRoom } = data as JoinedRoom;
    setPrivateCode(guestToken);

    try {
      await SecureStore.setItemAsync(`guest.${joinedRoom.roomId}`, guestToken);
      await SecureStore.setItemAsync(`guest-invite.${code}`, joinedRoom.roomId);
    } catch {
      setError('You joined, but this phone could not save all the details needed to reopen the room.');
    }

    setRoom(joinedRoom);
  } catch {
    setError('Could not open the room. Check your connection and try again.');
  } finally {
    setJoining(false);
  }
}
  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>Join vote</Text>

      {room ? (
        <>
            <VoteRoom key={room.roomId} roomId={room.roomId} role="guest" />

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
        </>
        
      ) : (
        <>
          <Text style={styles.text}>Invite code</Text>
          <TextInput
            accessibilityLabel="Invite code"
            style={styles.input}
            value={inviteCode}
            onChangeText={setInviteCode}
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Text style={styles.text}>Your name</Text>
          <TextInput
            accessibilityLabel="Your name"
            style={styles.input}
            value={displayName}
            onChangeText={setDisplayName}
            maxLength={60}
          />

          <Button title={joining ? 'Joining…' : 'Join vote'} onPress={joinRoom} disabled={joining} />
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title="Back to Create vote" onPress={onBack} disabled={joining} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, backgroundColor: '#FFFFFF', padding: 24, paddingTop: 72, gap: 12 },
  heading: { color: '#0F172A', fontSize: 28, fontWeight: 'bold' },
  text: { color: '#0F172A', fontSize: 16 },
  input: { color: '#0F172A', borderWidth: 1, borderColor: '#94A3B8', borderRadius: 8, padding: 12 },
  error: { color: '#A32424' },
});