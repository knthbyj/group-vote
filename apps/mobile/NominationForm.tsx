import { useEffect, useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View, Platform, Pressable } from 'react-native';
import * as SecureStore from 'expo-secure-store';


const apiUrl = process.env.EXPO_PUBLIC_API_URL;

export default function NominationForm({
  roomId,
  role = 'guest',
  participantSummary,
}: {
  roomId: string;
  role?: 'host' | 'guest';
  participantSummary?: string;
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

        {participantSummary ? (
          <Text style={styles.participantSummary}>{participantSummary}</Text>
        ) : null}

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
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: submitting, busy: submitting }}
        disabled={submitting}
        onPress={submitNomination}
        style={({ pressed }) => [
          styles.saveButton,
          submitting && styles.saveButtonDisabled,
          pressed && styles.saveButtonPressed,
        ]}
        >
        <Text style={styles.saveButtonText}>
          {submitting ? 'Saving…' : 'Save nomination'}
        </Text>
      </Pressable>
      {message ? <Text style={styles.label}>{message}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 10 },
  question: {
  color: '#281A16',
  fontFamily: Platform.select({ ios: 'Georgia', android: 'serif' }),
  fontSize: 36,
  fontWeight: '700',
},
label: {
  color: '#281A16',
  fontSize: 16,
},
input: {
  minHeight: 58,
  paddingHorizontal: 16,
  paddingVertical: 12,
  backgroundColor: '#FFF9F2',
  color: '#281A16',
  borderColor: '#DCC8BC',
  borderWidth: 1,
  borderRadius: 12,
  fontSize: 17,
},
saveButton: {
  minHeight: 52,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 14,
  backgroundColor: '#B83A2D',
  borderRadius: 12,
},
saveButtonDisabled: { backgroundColor: '#765B50' },
saveButtonPressed: { opacity: 0.85 },
saveButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
participantSummary: {
  color: '#694C41',
  fontSize: 14,
  fontWeight: '500',
},
  error: { color: '#A32424' },
  
});