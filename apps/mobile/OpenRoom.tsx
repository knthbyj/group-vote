import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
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
      <Text style={styles.heading}>{room ? 'Your vote room' : 'Open a room'}</Text>

      {room ? (
        <VoteRoom key={room.roomId} roomId={room.roomId} role={room.role} />
      ) : (
        <>
          <Text style={styles.text}>Private access code</Text>
          <TextInput
            accessibilityLabel="Private access code"
            style={styles.input}
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!opening}
          />
          <Button
            title={opening ? 'Opening…' : 'Open room'}
            onPress={openRoom}
            disabled={opening}
          />
        </>
      )}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title="Back to home" onPress={onBack} disabled={opening} />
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