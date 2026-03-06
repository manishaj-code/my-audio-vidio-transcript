import { useAuthenticator } from "@aws-amplify/ui-react";
import { useEffect, useMemo, useState } from "react";
import type { Schema } from "../amplify/data/resource";
import { generateClient } from "aws-amplify/data";
import { uploadData } from "aws-amplify/storage";
import { fetchAuthSession } from "aws-amplify/auth";
import outputs from "../amplify_outputs.json";

const client = generateClient<Schema>();

type Todo = Schema["Todo"]["type"];
type User = Schema["User"]["type"];

function App() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [script, setScript] = useState<string>("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [introductionResult, setIntroductionResult] = useState<{
    introductionId: string;
    audioKey: string;
    metadataKey: string;
    bucket: string;
    videoKey?: string;
    videoProvider?: string;
    videoTalkId?: string | null;
    videoTriggerError?: string | null;
  } | null>(null);

  const { user, signOut } = useAuthenticator();

  useEffect(() => {
    const sub = client.models.Todo.observeQuery().subscribe({
      next: (data) => setTodos([...data.items]),
    });

    const userSub = client.models.User.observeQuery().subscribe({
      next: (data) => setUsers([...data.items]),
    });

    return () => {
      sub.unsubscribe();
      userSub.unsubscribe();
    };
  }, []);

  function createTodo() {
    const content = window.prompt("Todo content");
    if (!content) return;
    void client.models.Todo.create({ content });
  }

  function deleteTodo(id: string) {
    void client.models.Todo.delete({ id });
  }

  function handleCreateUser() {
    const name = window.prompt("User name");
    if (!name) return;
    const description = window.prompt("User description") ?? "";
    void client.models.User.create({ name, description });
  }

  const selectedUser = useMemo(
    () => users.find((u) => u.id === selectedUserId) ?? null,
    [users, selectedUserId]
  );

  function handleSelectUser(id: string) {
    setSelectedUserId(id);
    const userRecord = users.find((u) => u.id === id);
    if (userRecord) {
      const baseScript =
        "Welcome to the introduction. Please meet our speaker.";
      const generatedScript = `${baseScript} My name is ${userRecord.name}. ${userRecord.description}`;
      setScript(generatedScript);
    }
  }

  function handleImageChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageFile(file);
  }

  async function handleGenerateIntroduction() {
    try {
      if (!selectedUser) {
        alert("Please select a user first.");
        return;
      }
      if (!script.trim()) {
        alert("Script cannot be empty.");
        return;
      }
      if (!imageFile) {
        alert("Please select a speaker image.");
        return;
      }

      setIsSubmitting(true);
      setStatusMessage("Uploading speaker image to S3...");
      setIntroductionResult(null);

      const imageKey = `introductions/${Date.now()}-${imageFile.name}`;

      await uploadData({
        path: imageKey,
        data: imageFile,
      }).result;

      setStatusMessage("Calling introduction generator API...");

      const apiConfig =
        (outputs as any).custom?.API?.IntroductionApi ??
        (outputs as any).custom?.api?.IntroductionApi;

      if (!apiConfig?.endpoint) {
        throw new Error(
          "Introduction API endpoint is not available in amplify_outputs.json"
        );
      }

      const session = await fetchAuthSession();
      const idToken = session.tokens?.idToken?.toString();
      if (!idToken) {
        throw new Error("Unable to retrieve ID token for authenticated user.");
      }

      const response = await fetch(`${apiConfig.endpoint}introduction`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: idToken,
        },
        body: JSON.stringify({
          userId: selectedUser.id,
          script,
          imageKey,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(
          `API request failed with status ${response.status}: ${errorBody}`
        );
      }

      const result = (await response.json()) as {
        introductionId: string;
        audioKey: string;
        metadataKey: string;
        bucket: string;
        videoKey?: string;
        videoProvider?: string;
        videoTalkId?: string | null;
        videoTriggerError?: string | null;
      };

      setIntroductionResult(result);
      setStatusMessage("Introduction created successfully and stored in S3.");
    } catch (error) {
      console.error(error);
      setStatusMessage(
        error instanceof Error ? error.message : "Failed to create introduction"
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main style={{ padding: "1.5rem", maxWidth: 960, margin: "0 auto" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>
            {user?.signInDetails?.loginId}&apos;s dashboard
          </h1>
          <p style={{ margin: 0, color: "#555" }}>
            Todo list and introduction video generator
          </p>
        </div>
        <button type="button" onClick={signOut}>
          Sign out
        </button>
      </header>

      <section
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1.5fr",
          gap: "2rem",
          alignItems: "flex-start",
        }}
      >
        <section>
          <h2>Todos</h2>
          <button type="button" onClick={createTodo}>
            + New todo
          </button>
          <ul>
            {todos.map((todo) => (
              <li
                key={todo.id}
                onClick={() => deleteTodo(todo.id)}
                style={{ cursor: "pointer" }}
                title="Click to delete"
              >
                {todo.content}
              </li>
            ))}
          </ul>
          <p>Click a todo item to delete it.</p>
        </section>

        <section>
          <h2>Introduction script &amp; media</h2>

          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              marginBottom: "0.75rem",
              alignItems: "center",
            }}
          >
            <label htmlFor="user-select" style={{ fontWeight: 600 }}>
              Select user:
            </label>
            <select
              id="user-select"
              value={selectedUserId}
              onChange={(e) => handleSelectUser(e.target.value)}
            >
              <option value="">-- choose a user --</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={handleCreateUser}>
              + New user
            </button>
          </div>

          {selectedUser && (
            <div style={{ marginBottom: "0.75rem", fontSize: "0.9rem" }}>
              <strong>Selected user description:</strong> {selectedUser.description}
            </div>
          )}

          <div style={{ marginBottom: "0.75rem" }}>
            <label
              htmlFor="speaker-image"
              style={{ display: "block", fontWeight: 600, marginBottom: 4 }}
            >
              Speaker photo (for lip-sync video):
            </label>
            <input
              id="speaker-image"
              type="file"
              accept="image/*"
              onChange={handleImageChange}
            />
          </div>

          <div style={{ marginBottom: "0.75rem" }}>
            <label
              htmlFor="script"
              style={{ display: "block", fontWeight: 600, marginBottom: 4 }}
            >
              Final introduction script:
            </label>
            <textarea
              id="script"
              rows={6}
              style={{ width: "100%" }}
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Select a user to auto-generate a script, or type your own..."
            />
          </div>

          <button
            type="button"
            onClick={handleGenerateIntroduction}
            disabled={isSubmitting}
          >
            {isSubmitting ? "Generating..." : "Generate introduction"}
          </button>

          {statusMessage && (
            <p style={{ marginTop: "0.75rem", color: "#555" }}>
              <strong>Status:</strong> {statusMessage}
            </p>
          )}

          {introductionResult && (
            <div
              style={{
                marginTop: "1rem",
                padding: "0.75rem",
                border: "1px solid #ddd",
                borderRadius: 4,
                fontSize: "0.9rem",
              }}
            >
              <strong>Introduction stored in S3</strong>
              <div>Bucket: {introductionResult.bucket}</div>
              <div>Audio key: {introductionResult.audioKey}</div>
              <div>Metadata key: {introductionResult.metadataKey}</div>
              <div>ID: {introductionResult.introductionId}</div>
              {introductionResult.videoKey && (
                <div>Video key: {introductionResult.videoKey}</div>
              )}
              {introductionResult.videoTalkId && (
                <div>Video provider talk id: {introductionResult.videoTalkId}</div>
              )}
              {introductionResult.videoTriggerError && (
                <div style={{ color: "darkred" }}>
                  Video trigger error: {introductionResult.videoTriggerError}
                </div>
              )}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

export default App;
