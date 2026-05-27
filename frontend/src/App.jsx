import { useState, useRef, useEffect } from 'react'

// ==========================================
// BANCOS DE PALABRAS CLASIFICADOS
// ==========================================
const BANCO_PALABRAS = [
  { palabra: "rata", fonema: "R", dificultad: "facil", emoji: "🐹" },
  { palabra: "río", fonema: "R", dificultad: "facil", emoji: "💧" },
  { palabra: "rosa", fonema: "R", dificultad: "facil", emoji: "🌹" },
  { palabra: "perro", fonema: "R", dificultad: "medio", emoji: "🐶" },
  { palabra: "carro", fonema: "R", dificultad: "medio", emoji: "🚗" },
  { palabra: "fruta", fonema: "R", dificultad: "medio", emoji: "🍎" },
  { palabra: "ferrocarril", fonema: "R", dificultad: "dificil", emoji: "🚂" },
  { palabra: "refrigerador", fonema: "R", dificultad: "dificil", emoji: "🧊" },

  { palabra: "sol", fonema: "S", dificultad: "facil", emoji: "☀️" },
  { palabra: "sapo", fonema: "S", dificultad: "facil", emoji: "🐸" },
  { palabra: "sopa", fonema: "S", dificultad: "facil", emoji: "🍲" },
  { palabra: "mesa", fonema: "S", dificultad: "medio", emoji: "🪑" },
  { palabra: "casa", fonema: "S", dificultad: "medio", emoji: "🏠" },
  { palabra: "estrella", fonema: "S", dificultad: "dificil", emoji: "⭐" },
  { palabra: "submarino", fonema: "S", dificultad: "dificil", emoji: "🤿" },

  { palabra: "luna", fonema: "L", dificultad: "facil", emoji: "🌙" },
  { palabra: "lobo", fonema: "L", dificultad: "facil", emoji: "🐺" },
  { palabra: "lápiz", fonema: "L", dificultad: "medio", emoji: "✏️" },
  { palabra: "bola", fonema: "L", dificultad: "medio", emoji: "⚽" },
  { palabra: "caracol", fonema: "L", dificultad: "dificil", emoji: "🐌" },
  { palabra: "almohada", fonema: "L", dificultad: "dificil", emoji: "🛌" }
];

const PALABRAS_ALIVIO = [
  { palabra: "mamá", fonema: "Neutro", dificultad: "facil", emoji: "👩" },
  { palabra: "papá", fonema: "Neutro", dificultad: "facil", emoji: "👨" },
  { palabra: "pan", fonema: "Neutro", dificultad: "facil", emoji: "🍞" },
  { palabra: "mano", fonema: "Neutro", dificultad: "facil", emoji: "✋" },
  { palabra: "gato", fonema: "Neutro", dificultad: "facil", emoji: "🐱" }
];

export default function App() {
  const obtenerUsuarioSeguro = () => {
    try { return JSON.parse(localStorage.getItem('usuario')) || null; } 
    catch { return null; }
  };
  
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [usuarioActivo, setUsuarioActivo] = useState(obtenerUsuarioSeguro());
  const [modoAuth, setModoAuth] = useState('login'); 
  const [formAuth, setFormAuth] = useState({ nombre: '', email: '', password: '' });
  const [errorAuth, setErrorAuth] = useState('');

  const [estaGrabando, setEstaGrabando] = useState(false);
  const [palabraObjeto, setPalabraObjeto] = useState(BANCO_PALABRAS[0]);
  const [estadoSubtitulo, setEstadoSubtitulo] = useState("¡Listo para iniciar la práctica!");
  const [erroresConsecutivos, setErroresConsecutivos] = useState(0);
  const [modoAlivioActivo, setModoAlivioActivo] = useState(false);
  const [historialSesion, setHistorialSesion] = useState([]);
  const [metricasGlobales, setMetricasGlobales] = useState({ R: 0, S: 0, L: 0, total: 0 });

  const mediaRecorderRef = useRef(null);
  const audioChunks = useRef([]);
  const canvasRef = useRef(null);
  const animationRef = useRef(null);
  const analyserRef = useRef(null);

  useEffect(() => {
    const stats = historialSesion.reduce((acc, item) => {
      if (!item.correcto && item.fonema !== "Neutro") acc[item.fonema] = (acc[item.fonema] || 0) + 1;
      acc.total += 1;
      return acc;
    }, { R: 0, S: 0, L: 0, total: 0 });
    setMetricasGlobales(stats);
  }, [historialSesion]);

  const handleAuth = async (e) => {
    e.preventDefault();
    setErrorAuth('');
    const endpoint = modoAuth === 'login' ? '/auth/login' : '/auth/registrar';
    
    try {
      const res = await fetch(`http://localhost:8000${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formAuth)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Error en autenticación");

      if (modoAuth === 'registro') {
        setModoAuth('login');
        setErrorAuth("¡Registro exitoso! Ahora inicia sesión.");
      } else {
        localStorage.setItem('token', data.access_token);
        localStorage.setItem('usuario', JSON.stringify(data.usuario));
        setToken(data.access_token);
        setUsuarioActivo(data.usuario);
      }
    } catch (err) {
      setErrorAuth(err.message);
    }
  };

  const cerrarSesion = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    setToken(null);
    setUsuarioActivo(null);
    setHistorialSesion([]);
  };

  const iniciarGrabacion = async (e) => {
    if (e) e.preventDefault();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setEstadoSubtitulo("⚠️ Permiso bloqueado. Usa PC o HTTPS.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorderRef.current = new MediaRecorder(stream);
      
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyserRef.current = audioCtx.createAnalyser();
      const source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyserRef.current);
      dibujarOndas();

      mediaRecorderRef.current.ondataavailable = (event) => audioChunks.current.push(event.data);
      mediaRecorderRef.current.onstop = enviarAlBackend;
      
      audioChunks.current = [];
      mediaRecorderRef.current.start();
      setEstaGrabando(true);
      setEstadoSubtitulo("¡Te estoy escuchando con atención! 🎤");
    } catch (err) { 
      setEstadoSubtitulo("Error: Permitir acceso al micrófono 🥺"); 
    }
  };

  const detenerGrabacion = (e) => {
    if (e) e.preventDefault();
    if (mediaRecorderRef.current && estaGrabando) {
      mediaRecorderRef.current.stop();
      setEstaGrabando(false);
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    }
  };

  const cambiarPalabraManual = () => {
    const bancoFiltrado = modoAlivioActivo ? PALABRAS_ALIVIO : BANCO_PALABRAS;
    let nueva = bancoFiltrado[Math.floor(Math.random() * bancoFiltrado.length)];
    while(nueva.palabra === palabraObjeto.palabra && bancoFiltrado.length > 1) {
      nueva = bancoFiltrado[Math.floor(Math.random() * bancoFiltrado.length)];
    }
    setPalabraObjeto(nueva);
    setEstadoSubtitulo("¡Palabra cambiada! Vamos a intentar.");
  };

  const enviarAlBackend = async () => {
    setEstadoSubtitulo("Procesando y analizando fonemas... 🕵️");
    const blob = new Blob(audioChunks.current, { type: 'audio/webm' });
    const form = new FormData();
    form.append("audio", blob);
    form.append("palabra_esperada", palabraObjeto.palabra);
    form.append("token", token); 

    try {
      const res = await fetch("http://localhost:8000/analizar-voz", { method: "POST", body: form });
      const data = await res.json();
      
      if (res.status === 401) {
        setEstadoSubtitulo("⚠️ Sesión inválida. Inicia sesión de nuevo.");
        return;
      }
      
      if (data.estado === "éxito") {
        const esCorrecto = data.es_correcto;
        let nuevosErrores = esCorrecto ? 0 : erroresConsecutivos + 1;
        let proximoModoAlivio = modoAlivioActivo;

        if (!esCorrecto && nuevosErrores >= 2 && !modoAlivioActivo) {
          proximoModoAlivio = true;
          setEstadoSubtitulo("¡Modo Motivación Activado! Estrellas extra ✨");
        } else if (esCorrecto && modoAlivioActivo) {
          proximoModoAlivio = false;
          nuevosErrores = 0;
        }

        setErroresConsecutivos(nuevosErrores);
        setModoAlivioActivo(proximoModoAlivio);

        const nuevoRegistro = {
          palabra: palabraObjeto.palabra,
          captura: data.transcripcion_cruda,
          correcto: esCorrecto,
          error: data.metricas.tasa_error,
          diagnostico: data.diagnostico_fonetico,
          fonema: palabraObjeto.fonema,
          hora: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        };
        setHistorialSesion(prev => [nuevoRegistro, ...prev]);
        setEstadoSubtitulo(esCorrecto ? "¡Excelente, pronunciación perfecta! 🌟" : "¡Buen intento! Sigamos practicando 💪");
        
        setTimeout(() => {
          const banco = proximoModoAlivio ? PALABRAS_ALIVIO : BANCO_PALABRAS;
          setPalabraObjeto(banco[Math.floor(Math.random() * banco.length)]);
          setEstadoSubtitulo(proximoModoAlivio ? "¡Una palabra súper fácil para ti! 🥰" : "¡Siguiente palabra lista!");
        }, 2500);
      } else {
        setEstadoSubtitulo("❌ Error del servidor. Revisa la consola de Python.");
      }
    } catch (err) {
      setEstadoSubtitulo("Error al conectar con el servidor central.");
    }
  };

  const dibujarOndas = () => {
    const canvas = canvasRef.current;
    if(!canvas) return;
    const ctx = canvas.getContext("2d");
    const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
    const draw = () => {
      animationRef.current = requestAnimationFrame(draw);
      analyserRef.current.getByteTimeDomainData(dataArray);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.lineWidth = 4; 
      ctx.strokeStyle = modoAlivioActivo ? "#f59e0b" : "#3b82f6"; 
      ctx.beginPath();
      let x = 0;
      for(let i = 0; i < dataArray.length; i++) {
        let v = dataArray[i] / 128.0; 
        let y = v * canvas.height / 2;
        if(i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        x += canvas.width / dataArray.length;
      }
      ctx.stroke();
    };
    draw();
  };

  // ==========================================
  // ESTILOS INYECTADOS (ESTILO UIVERSE.IO)
  // ==========================================
  const UiverseStyles = () => (
    <style>
      {`
        /* Efecto de Flotación para el Emoji */
        @keyframes float-emoji {
          0% { transform: translateY(0px); }
          50% { transform: translateY(-15px); }
          100% { transform: translateY(0px); }
        }
        .emoji-float {
          animation: float-emoji 3s ease-in-out infinite;
          display: inline-block;
        }

        /* Uiverse Input Animado */
        .uiverse-input {
          width: 100%;
          background-color: #f8fafc;
          padding: 16px;
          border: 2px solid transparent;
          border-radius: 12px;
          font-size: 1rem;
          color: #0f172a;
          transition: all 0.3s ease;
          box-sizing: border-box;
        }
        .uiverse-input:focus {
          background-color: #ffffff;
          border-color: #3b82f6;
          box-shadow: 0px 8px 20px -5px rgba(59, 130, 246, 0.2);
          outline: none;
        }

        /* Uiverse Botón de Login (Gradiente) */
        .uiverse-btn-login {
          padding: 16px;
          background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
          color: white;
          border: none;
          border-radius: 12px;
          font-weight: bold;
          font-size: 1.05rem;
          cursor: pointer;
          transition: transform 0.2s, box-shadow 0.2s;
        }
        .uiverse-btn-login:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 20px -10px rgba(37, 99, 235, 0.8);
        }

        /* Uiverse Botón Saltar Palabra (Neo-Brutalism) */
        .uiverse-btn-skip {
          position: relative;
          padding: 14px 35px;
          background: #ffffff;
          font-size: 16px;
          font-weight: 700;
          color: #334155;
          border: 2px solid #cbd5e1;
          border-radius: 14px;
          box-shadow: 0 0 0 #cbd5e1;
          transition: all 0.2s ease-in-out;
          cursor: pointer;
        }
        .uiverse-btn-skip:hover {
          transform: translate(-4px, -4px);
          box-shadow: 6px 6px 0 #cbd5e1;
        }
        .uiverse-btn-skip:active {
          transform: translate(0, 0);
          box-shadow: 0 0 0 #cbd5e1;
        }

        /* Uiverse Botón de Micrófono 3D Físico */
        .uiverse-btn-mic-idle {
          appearance: none;
          background-color: #10b981;
          border: 2px solid #047857;
          border-radius: 24px;
          color: #fff;
          cursor: pointer;
          font-size: 1.4rem;
          font-weight: 800;
          padding: 24px 40px;
          width: 100%;
          max-width: 450px;
          transition: all 0.2s cubic-bezier(.23, 1, 0.32, 1);
          user-select: none;
          box-shadow: 0 8px 0 #047857;
          transform: translateY(0);
        }
        .uiverse-btn-mic-idle:hover {
          box-shadow: 0 10px 0 #047857;
          transform: translateY(-2px);
        }

        /* El botón cuando se está hundiendo/grabando */
        @keyframes pulse-red {
          0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); }
          70% { box-shadow: 0 0 0 25px rgba(239, 68, 68, 0); }
          100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); }
        }
        .uiverse-btn-mic-recording {
          appearance: none;
          background-color: #ef4444;
          border: 2px solid #b91c1c;
          border-radius: 24px;
          color: #fff;
          cursor: pointer;
          font-size: 1.4rem;
          font-weight: 800;
          padding: 24px 40px;
          width: 100%;
          max-width: 450px;
          user-select: none;
          transform: translateY(8px);
          box-shadow: 0 0 0 0 rgba(239, 68, 68, 0);
          animation: pulse-red 1.5s infinite cubic-bezier(0.66, 0, 0, 1);
        }

        /* Botón de Micrófono cuando el Modo Alivio está activo (Amarillo) */
        .uiverse-btn-mic-alivio {
          background-color: #f59e0b;
          border-color: #b45309;
          box-shadow: 0 8px 0 #b45309;
        }
        .uiverse-btn-mic-alivio:hover {
          box-shadow: 0 10px 0 #b45309;
          transform: translateY(-2px);
        }
        
        /* Animación suave para tarjetas clínicas */
        .clinical-card {
          transition: all 0.3s ease;
        }
        .clinical-card:hover {
          transform: scale(1.02);
          box-shadow: 0 10px 15px -3px rgba(0,0,0,0.05);
        }
      `}
    </style>
  );

  // ==========================================
  // PANTALLA DE LOGIN
  // ==========================================
  if (!token) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh", background: "radial-gradient(circle at top left, #e0e7ff, #f8fafc)", fontFamily: "'Poppins', sans-serif", padding: "20px" }}>
        <UiverseStyles />
        <div style={{ background: "rgba(255, 255, 255, 0.9)", backdropFilter: "blur(10px)", padding: "40px", borderRadius: "24px", boxShadow: "0 25px 50px -12px rgba(0,0,0,0.1)", width: "100%", maxWidth: "400px", border: "1px solid rgba(255,255,255,0.5)" }}>
          <h1 style={{ color: "#1e40af", textAlign: "center", margin: "0", fontSize: "2.2rem" }}>SpeechKids AI 🎮</h1>
          <p style={{ textAlign: "center", color: "#64748b", marginBottom: "30px", marginTop: "5px", fontWeight: "500" }}>{modoAuth === 'login' ? 'Iniciar Sesión Clínica' : 'Registrar Nuevo Paciente'}</p>
          
          <form onSubmit={handleAuth} style={{ display: "flex", flexDirection: "column", gap: "15px" }}>
            {modoAuth === 'registro' && (
              <input className="uiverse-input" type="text" placeholder="Nombre completo" required onChange={e => setFormAuth({...formAuth, nombre: e.target.value})} />
            )}
            <input className="uiverse-input" type="email" placeholder="Correo electrónico" required onChange={e => setFormAuth({...formAuth, email: e.target.value})} />
            <input className="uiverse-input" type="password" placeholder="Contraseña" required onChange={e => setFormAuth({...formAuth, password: e.target.value})} />
            
            {errorAuth && <p style={{ color: "#ef4444", fontSize: "0.85rem", margin: 0, textAlign: "center", fontWeight: "bold" }}>{errorAuth}</p>}
            
            <button type="submit" className="uiverse-btn-login" style={{ marginTop: "10px" }}>
              {modoAuth === 'login' ? 'Entrar al Dashboard' : 'Crear Cuenta'}
            </button>
          </form>
          
          <p style={{ textAlign: "center", marginTop: "25px", fontSize: "0.95rem", color: "#64748b" }}>
            {modoAuth === 'login' ? '¿No tienes cuenta? ' : '¿Ya tienes cuenta? '}
            <span style={{ color: "#3b82f6", cursor: "pointer", fontWeight: "bold" }} onClick={() => setModoAuth(modoAuth === 'login' ? 'registro' : 'login')}>
              {modoAuth === 'login' ? 'Regístrate' : 'Inicia Sesión'}
            </span>
          </p>
        </div>
      </div>
    );
  }

  // ==========================================
  // DASHBOARD PRINCIPAL 
  // ==========================================
  return (
    // CONTENEDOR PRINCIPAL: Altura bloqueada a 100vh para evitar que se descuadre
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(350px, 1fr))", height: "100vh", overflow: "hidden", backgroundColor: "#f8fafc", fontFamily: "'Poppins', sans-serif" }}>
      <UiverseStyles />

      {/* --- SECCIÓN IZQUIERDA: EL JUEGO (Con Scroll Independiente) --- */}
      <div style={{ padding: "40px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-start", backgroundColor: modoAlivioActivo ? "#fef3c7" : "#eff6ff", transition: "background-color 0.5s ease", height: "100vh", overflowY: "auto" }}>
        
        {/* Header Superior */}
        <div style={{ display: "flex", width: "100%", maxWidth: "600px", justifyContent: "space-between", alignItems: "center", marginBottom: "30px" }}>
          <div>
            <h1 style={{ color: modoAlivioActivo ? "#d97706" : "#1e40af", margin: 0, fontSize: "clamp(1.5rem, 3vw, 2.2rem)" }}>SpeechKids 🎮</h1>
            <p style={{ margin: "5px 0 0 0", color: "#64748b", fontWeight: 500 }}>Práctica Nativa - <strong style={{color:"#3b82f6"}}>{usuarioActivo?.nombre}</strong></p>
          </div>
          <button onClick={cerrarSesion} style={{ padding: "10px 15px", backgroundColor: "#ef4444", color: "white", border: "none", borderRadius: "10px", fontWeight: "bold", cursor: "pointer", height: "fit-content", transition: "background 0.2s" }}>
            Salir
          </button>
        </div>

        {/* Tarjeta Central del Juego */}
        <div style={{ backgroundColor: "white", width: "100%", maxWidth: "600px", padding: "40px 20px", borderRadius: "32px", textAlign: "center", boxShadow: "0 20px 25px -5px rgba(0,0,0,0.05)", marginBottom: "30px", display: "flex", flexDirection: "column", alignItems: "center" }}>
          
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "10px", marginBottom: "20px" }}>
            <span style={{ padding: "6px 16px", borderRadius: "20px", fontSize: "0.85rem", fontWeight: "bold", backgroundColor: "#f1f5f9", color: "#475569", textTransform: "uppercase" }}>
              Fonema objetivo: /{palabraObjeto.fonema}/
            </span>
            <span style={{ padding: "6px 16px", borderRadius: "20px", fontSize: "0.85rem", fontWeight: "bold", backgroundColor: palabraObjeto.dificultad === "dificil" ? "#fee2e2" : palabraObjeto.dificultad === "medio" ? "#fef3c7" : "#dcfce7", color: palabraObjeto.dificultad === "dificil" ? "#991b1b" : palabraObjeto.dificultad === "medio" ? "#92400e" : "#166534" }}>
              Dificultad: {palabraObjeto.dificultad}
            </span>
          </div>

          <div className="emoji-float" style={{ fontSize: "clamp(80px, 15vw, 120px)", lineHeight: 1 }}>{palabraObjeto.emoji}</div>
          <h1 style={{ fontSize: "clamp(45px, 10vw, 75px)", margin: "10px 0", color: "#1e293b", textTransform: "uppercase", letterSpacing: "1px", fontWeight: 800 }}>{palabraObjeto.palabra}</h1>
          <p style={{ fontSize: "clamp(1rem, 3vw, 1.25rem)", color: "#475569", minHeight: "30px", margin: "10px 0 25px 0", fontWeight: 600 }}>{estadoSubtitulo}</p>
          
          <div style={{ width: "100%", maxWidth: "450px", height: "80px", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "30px" }}>
            <canvas ref={canvasRef} width="450" height="80" style={{ display: estaGrabando ? "block" : "none", borderRadius: "16px", backgroundColor: "#1e293b", width: "100%" }} />
          </div>

          {/* Botón de Grabación Inteligente Uiverse */}
          <button 
            onMouseDown={iniciarGrabacion} onMouseUp={detenerGrabacion}
            onTouchStart={iniciarGrabacion} onTouchEnd={detenerGrabacion}
            className={estaGrabando ? "uiverse-btn-mic-recording" : `uiverse-btn-mic-idle ${modoAlivioActivo ? "uiverse-btn-mic-alivio" : ""}`}
          >
            {estaGrabando ? "🔴 Suelta para evaluar..." : "🛑 Mantén para hablar"}
          </button>
        </div>

        {/* Botón Saltar Palabra Uiverse */}
        <button className="uiverse-btn-skip" onClick={cambiarPalabraManual}>
          Saltar palabra alternativa 🔄
        </button>
      </div>

      {/* --- SECCIÓN DERECHA: DASHBOARD CLÍNICO (Con Scroll Independiente) --- */}
      <div style={{ backgroundColor: "white", borderLeft: "1px solid #e2e8f0", padding: "40px", height: "100vh", overflowY: "auto" }}>
        
        <div style={{ borderBottom: "2px solid #f1f5f9", paddingBottom: "20px", marginBottom: "30px", textAlign: "center" }}>
          <h2 style={{ margin: 0, color: "#0f172a", fontSize: "1.75rem", fontWeight: 800 }}>Monitoreo Clínico</h2>
          <p style={{ margin: "5px 0 0 0", color: "#64748b", fontSize: "0.95rem" }}>Métricas fonéticas en tiempo real</p>
        </div>

        <h3 style={{ fontSize: "0.9rem", color: "#475569", textTransform: "uppercase", letterSpacing: "1px", margin: "0 0 15px 0", textAlign: "center" }}>Prevalencia de Errores</h3>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: "15px", marginBottom: "40px" }}>
          <div className="clinical-card" style={{ padding: "20px 10px", backgroundColor: "#fee2e2", borderRadius: "18px", border: "1px solid #fca5a5", textAlign: "center" }}>
            <span style={{ fontSize: "0.85rem", color: "#991b1b", fontWeight: 700 }}>Rotacismo (/R/)</span>
            <h2 style={{ margin: "5px 0 0 0", color: "#991b1b", fontSize: "2rem", fontWeight: 800 }}>{metricasGlobales.R}</h2>
          </div>
          <div className="clinical-card" style={{ padding: "20px 10px", backgroundColor: "#fef3c7", borderRadius: "18px", border: "1px solid #fde68a", textAlign: "center" }}>
            <span style={{ fontSize: "0.85rem", color: "#92400e", fontWeight: 700 }}>Sigmatismo (/S/)</span>
            <h2 style={{ margin: "5px 0 0 0", color: "#92400e", fontSize: "2rem", fontWeight: 800 }}>{metricasGlobales.S}</h2>
          </div>
          <div className="clinical-card" style={{ padding: "20px 10px", backgroundColor: "#e0f2fe", borderRadius: "18px", border: "1px solid #bae6fd", textAlign: "center" }}>
            <span style={{ fontSize: "0.85rem", color: "#0369a1", fontWeight: 700 }}>Lambdacismo (/L/)</span>
            <h2 style={{ margin: "5px 0 0 0", color: "#0369a1", fontSize: "2rem", fontWeight: 800 }}>{metricasGlobales.L}</h2>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
          <h3 style={{ fontSize: "0.9rem", color: "#475569", textTransform: "uppercase", letterSpacing: "1px", margin: 0 }}>Historial Fonético</h3>
          <span style={{ fontSize: "0.8rem", color: "#64748b", backgroundColor: "#f1f5f9", padding: "6px 12px", borderRadius: "12px", fontWeight: "bold" }}>
            {historialSesion.length} Intentos totales
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "15px", paddingBottom: "40px" }}>
          {historialSesion.length === 0 ? (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "150px", border: "2px dashed #cbd5e1", borderRadius: "20px", color: "#94a3b8", fontSize: "0.95rem", backgroundColor: "#f8fafc" }}>
              Esperando capturas de audio del paciente...
            </div>
          ) : (
            historialSesion.map((reg, index) => (
              <div key={index} className="clinical-card" style={{ padding: "20px", borderRadius: "20px", backgroundColor: reg.correcto ? "#f0fdf4" : "#fff9f5", border: `1px solid ${reg.correcto ? "#bbf7d0" : "#ffedd5"}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
                  <span style={{ fontWeight: 700, color: "#1e293b", fontSize: "1.1rem" }}>
                    {reg.palabra.toUpperCase()} <span style={{ fontWeight: 500, color: "#64748b", fontSize: "0.95rem" }}>→ "{reg.captura}"</span>
                  </span>
                  <span style={{ padding: "6px 12px", borderRadius: "8px", fontSize: "0.85rem", fontWeight: "bold", backgroundColor: reg.correcto ? "#dcfce7" : "#fee2e2", color: reg.correcto ? "#166534" : "#991b1b", border: `1px solid ${reg.correcto ? "#86efac" : "#fca5a5"}` }}>
                    {reg.correcto ? "Acierto ✅" : `CER: ${reg.error}%`}
                  </span>
                </div>
                {!reg.correcto && (
                  <div style={{ marginTop: "12px", padding: "12px 14px", backgroundColor: "#fff5ed", borderRadius: "10px", borderLeft: "4px solid #f97316" }}>
                    <p style={{ margin: 0, fontSize: "0.9rem", color: "#7c2d12", fontWeight: 600 }}><strong>Diagnóstico:</strong> {reg.diagnostico}</p>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}