import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import VoteRoom from './VoteRoom';

type OpenedRoom = {
  roomId: string;
  role: 'host' | 'guest';
  accessExpiresAt: string;
};

const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export default function OpenRoom({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('');
  const [room, setRoom] = useState<OpenedRoom | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  async function openRoom() {
    const accessCode = code.trim().toLowerCase();
    setError('');

    if (/^[0-9a-f]{16}$/.test(accessCode)) {
      setError('That is a shared invite code. Use Join a vote.');
      return;
    }

    if (!/^[0-9a-f]{64}$/.test(accessCode)) {
      setError('Enter your 64-character private access code.');
      return;
    }

    if (!apiUrl) {
      setError('The API URL is missing.');
      return;
    }

    setOpening(true);

    try {
      const response = await fetch(`${apiUrl}/rooms/open`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessCode}` },
      });

      if (response.status === 401) {
        setError('This private access code is invalid or has expired.');
        return;
      }

      if (!response.ok) {
        setError(`Could not open the room (HTTP ${response.status}).`);
        return;
      }

      const openedRoom: OpenedRoom = await response.json();

      await SecureStore.setItemAsync(
        `${openedRoom.role}.${openedRoom.roomId}`,
        accessCode,
      );

      setRoom(openedRoom);
      setCode('');
    } catch {
      setError('Could not open the room. Check your connection and try again.');
    } finally {
      setOpening(false);
    }
  }

  return (
  <ScrollView
    contentContainerStyle={styles.screen}
    keyboardShouldPersistTaps="handled"
  >
    <Text style={styles.brand}>GroupVote</Text>

    {room ? (
      <VoteRoom key={room.roomId} roomId={room.roomId} role={room.role} />
    ) : (
      <>
        <Text accessibilityRole="header" style={styles.heading}>
          Open a room
        </Text>

        <Text style={styles.label}>Private access code</Text>
        <TextInput
          accessibilityLabel="Private access code"
          style={styles.input}
          placeholder="Paste your private access code"
          placeholderTextColor="#765B50"
          value={code}
          onChangeText={setCode}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!opening}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: opening, busy: opening }}
          disabled={opening}
          onPress={openRoom}
          style={({ pressed }) => [
            styles.primaryButton,
            (pressed || opening) && styles.dimmedButton,
          ]}
        >
          <Text style={styles.primaryButtonText}>
            {opening ? 'Opening…' : 'Open room'}
          </Text>
        </Pressable>
      </>
    )}

    {error ? <Text style={styles.error}>{error}</Text> : null}

    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: opening }}
      disabled={opening}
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
  brand: { color: '#8E2C21', fontSize: 16, fontWeight: '700' },
  heading: {
    color: '#281A16',
    fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
    fontSize: 36,
    fontWeight: '700',
    marginBottom: 8,
  },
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
  error: { color: '#A32424', fontSize: 15 },
});