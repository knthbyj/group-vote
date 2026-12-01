import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput, Pressable, Platform } from 'react-native';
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
      <Text style={styles.brand}>GroupVote</Text>
        {!room ? (
          <Text accessibilityRole="header" style={styles.heading}>
            Join a vote
          </Text>
        ) : null}

      {room ? (
        <>
            <VoteRoom key={room.roomId} roomId={room.roomId} privateCode={privateCode} accessExpiresAt={room.accessExpiresAt} role="guest" />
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

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: joining, busy: joining }}
            disabled={joining}
            onPress={joinRoom}
            style={({ pressed }) => [
              styles.primaryButton,
              (pressed || joining) && styles.dimmedButton,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {joining ? 'Joining…' : 'Join vote'}
            </Text>
          </Pressable>
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: joining }}
        disabled={joining}
        onPress={onBack}
        style={styles.secondaryButton}
      >
        <Text style={styles.secondaryButtonText}>Back to home</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flexGrow: 1,
    backgroundColor: '#FFF5EA',
    paddingHorizontal: 24,
    paddingTop: 72,
    paddingBottom: 32,
    gap: 12,
  },
  brand: {
    color: '#8E2C21',
    fontSize: 16,
    fontWeight: '700',
  },
  heading: {
    color: '#281A16',
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
    fontSize: 36,
    fontWeight: '700',
    marginBottom: 8,
  },
  text: {
    color: '#281A16',
    fontSize: 16,
  },
  input: {
    minHeight: 48,
    color: '#281A16',
    backgroundColor: '#FFF9F2',
    borderColor: '#DCC8BC',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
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
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  dimmedButton: { opacity: 0.7 },
  secondaryButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  secondaryButtonText: {
    color: '#8E2C21',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  error: {
    color: '#A32424',
    fontSize: 15,
  },
});