import { useEffect, useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';


const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export default function NominationForm({
  roomId,
  role = 'guest',
}: {
  roomId: string;
  role?: 'host' | 'guest';
}) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [question, setQuestion] = useState('');
  const [questionError, setQuestionError] = useState('');

    useEffect(() => {
    let active = true;
    setQuestion('');
    setQuestionError('');

    async function loadQuestion() {
        try {
        if (!apiUrl) {
            throw new Error('The API URL is missing.');
        }

        const token = await SecureStore.getItemAsync(`${role}.${roomId}`);

        if (!token) {
            throw new Error('This phone has no saved session for this room.');
        }

        const response = await fetch(`${apiUrl}/rooms/${roomId}`, {
            headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
            throw new Error(`Could not load the vote question (HTTP ${response.status}).`);
        }

        const room: { question: string } = await response.json();

        if (active) {
            setQuestion(room.question);
        }
        } catch (error) {
        if (active) {
            setQuestionError(
            error instanceof Error ? error.message : 'Could not load the vote question.',
            );
        }
        }
    }

    void loadQuestion();

    return () => {
        active = false;
    };
    }, [roomId, role]);
  

  async function submitNomination() {
    const suggestion = title.trim();
    setMessage('');
    setError('');

    if (!suggestion) {
      setError('Enter a nomination.');
      return;
    }

    if (!apiUrl) {
      setError('Set EXPO_PUBLIC_API_URL in apps/mobile/.env.local.');
      return;
    }

    setSubmitting(true);

    try {
        const token = await SecureStore.getItemAsync(`${role}.${roomId}`);

        if (!token) {
            setError(`This phone has no saved ${role} session for this room.`);
        return;
        }

      const response = await fetch(`${apiUrl}/rooms/${roomId}/nominations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: suggestion }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? `Could not submit (HTTP ${response.status}).`);
        return;
      }

      setTitle('');
      setMessage(`Your nomination is now “${data.title}”.`);
    } catch {
      setError('Could not submit the nomination. Check your connection.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={styles.form}>
        {questionError ? (
            <Text style={styles.error}>{questionError}</Text>
        ) : (
        <Text style={styles.question}>
            {question || 'Loading vote question…'}
        </Text>
        )}
      <Text style={styles.label}>Your nomination</Text>
      <TextInput
        accessibilityLabel="Your nomination"
        style={styles.input}
        placeholder="e.g. Ramen"
        placeholderTextColor="#64748B"
        value={title}
        onChangeText={setTitle}
        maxLength={120}
        editable={!submitting}
      />
      <Button
        title={submitting ? 'Adding…' : 'Add nomination'}
        onPress={submitNomination}
        disabled={submitting}
      />
      {message ? <Text style={styles.label}>{message}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 10 },
  label: { color: '#0F172A', fontSize: 16 },
  input: {
    color: '#0F172A',
    borderWidth: 1,
    borderColor: '#94A3B8',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
  },
  question: {
  color: '#0F172A',
  fontSize: 22,
  fontWeight: '700',
},
  error: { color: '#A32424' },
});