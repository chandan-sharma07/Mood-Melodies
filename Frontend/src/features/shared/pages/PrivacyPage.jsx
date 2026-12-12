import { Link } from "react-router-dom";

const PrivacyPage = () => {
  const contactEmail = String(import.meta.env.VITE_CONTACT_EMAIL || "").trim();

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "var(--bg)",
        color: "var(--text)",
        padding: "var(--space-6) var(--space-4)",
      }}
    >
      <div
        style={{
          maxWidth: "720px",
          margin: "0 auto",
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "var(--space-6)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-4)",
          lineHeight: 1.6,
          fontSize: "var(--font-sm)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "var(--space-3)" }}>
          <h1 style={{ fontSize: "var(--font-lg)", fontWeight: "var(--weight-medium)", margin: 0 }}>
            Privacy Notice
          </h1>
          <Link to="/" style={{ fontSize: "var(--font-xs)", color: "var(--accent)" }}>
            Back to app
          </Link>
        </div>

        <section>
          <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
            What is stored
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            When you create an account and use Mood Melodies, the database stores your email address,
            username, bcrypt password hash, mood labels with their source (camera or manual) and timestamps,
            and play events (track ID, title, artist, mood, track duration, seconds listened, how playback ended, and timestamp).
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
            What is never stored
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            Webcam video frames and camera images are never stored or uploaded. Facial expression estimation runs
            locally in your browser using WebAssembly, and only the resulting mood label is sent to the server.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
            Cookies and browser storage
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            The app sets one httpOnly authentication cookie to keep you signed in. Browser localStorage is used
            for your camera preference, timezone setting, and any unsent offline events tied to your account
            (which are cleared when you sign out).
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
            Third-party services
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            Mood Melodies uses Vercel for frontend hosting and API proxying, Render for backend hosting,
            MongoDB Atlas for database storage, and Jamendo for streaming audio tracks and cover images.
            If Sentry error monitoring is enabled in an environment, error reports are sent to Sentry with
            request bodies, cookies, headers, and URL query strings removed.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
            Retention and your controls
          </h2>
          <p style={{ margin: 0, color: "var(--text-muted)" }}>
            Your account and event history are kept until you delete them. You can export all of your mood
            and play events as CSV or delete your event history on the History page, and permanently delete
            your account and all associated data from Settings.
          </p>
        </section>

        {contactEmail && (
          <section>
            <h2 style={{ fontSize: "var(--font-base)", fontWeight: "var(--weight-medium)", marginBottom: "var(--space-1)" }}>
              Contact
            </h2>
            <p style={{ margin: 0, color: "var(--text-muted)" }}>
              Questions about this notice: <a href={`mailto:${contactEmail}`} style={{ color: "var(--accent)" }}>{contactEmail}</a>
            </p>
          </section>
        )}
      </div>
    </div>
  );
};

export default PrivacyPage;
