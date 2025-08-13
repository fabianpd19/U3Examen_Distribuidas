import { useEffect, useMemo, useState } from "react";
import io from "socket.io-client";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:3001";

export default function Home() {
  const [sessionChecked, setSessionChecked] = useState(false);
  const [user, setUser] = useState(null);
  const [words, setWords] = useState([]);
  const [socketRef, setSocketRef] = useState(null);
  const [word, setWord] = useState("");

  // Verifica sesión -> obtiene token de socket -> conecta socket
  useEffect(() => {
    const init = async () => {
      try {
        // 1) ping a perfil (cookie HttpOnly via credentials)
        const prof = await fetch(`${BACKEND_URL}/api/profile`, {
          method: "GET",
          credentials: "include",
        });
        if (prof.status === 401) {
          setSessionChecked(true);
          setUser(null);
          return;
        }
        const { user } = await prof.json();
        setUser(user);

        // 2) pedir token corto para socket
        const tokRes = await fetch(`${BACKEND_URL}/api/socket-token`, {
          method: "GET",
          credentials: "include",
        });
        const { socketToken } = await tokRes.json();

        // 3) conectar socket con token
        const s = io(BACKEND_URL, {
          auth: { token: socketToken },
          withCredentials: true,
        });

        s.on("connect", () => {});
        s.on("words:init", (list) => setWords(list || []));
        s.on("words:update", (list) => setWords(list || []));

        setSocketRef(s);
      } catch (e) {
        console.error(e);
      } finally {
        setSessionChecked(true);
      }
    };
    init();

    return () => {
      if (socketRef) socketRef.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxCount = useMemo(
    () => (words.length ? Math.max(...words.map((w) => w.count)) : 1),
    [words]
  );

  const sendWord = (e) => {
    e.preventDefault();
    if (!socketRef) return;
    const clean = word.trim();
    if (!clean) return;
    socketRef.emit("word:new", { text: clean });
    setWord("");
  };

  if (!sessionChecked) {
    return (
      <main style={{ padding: 24 }}>
        <p>Cargando…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="wrap">
        <h1>☁ Generador de Lluvia de Palabras</h1>
        <p>Para participar, inicia sesión con Google.</p>
        <a className="btn" href={`${BACKEND_URL}/auth/google`}>
          Iniciar sesión con Google
        </a>
      </main>
    );
  }

  return (
    <main className="wrap">
      <header className="bar">
        <div className="user">
          {user?.picture ? <img src={user.picture} alt="" /> : null}
          <div>
            <strong>{user?.name}</strong>
            <small>{user?.email}</small>
          </div>
        </div>
        <a className="btn outline" href={`${BACKEND_URL}/auth/google`}>
          Cambiar de cuenta
        </a>
      </header>

      <h1>☁ Generador de Lluvia de Palabras</h1>

      <form className="form" onSubmit={sendWord}>
        <input
          type="text"
          placeholder="Escribe una palabra y presiona Enter.…"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          maxLength={32}
          required
        />
        <button type="submit">Enviar</button>
      </form>

      <section className="cloud">
        {words.map(({ text, count }) => {
          // tamaño en función del conteo (escala 1..max -> 0.9em..3em)
          const size = 0.9 + (2.1 * count) / (maxCount || 1);
          const rotate = ((text.charCodeAt(0) + count) % 3) - 1; // -1,0,1
          return (
            <span
              key={text}
              className="tag"
              style={{
                fontSize: `${size}em`,
                transform: `rotate(${rotate * 6}deg)`,
              }}
              title={`${text} (${count})`}
            >
              {text}
            </span>
          );
        })}
        {!words.length && (
          <p>Aún no hay palabras. ¡Sé el primero en enviar una!</p>
        )}
      </section>
    </main>
  );
}
