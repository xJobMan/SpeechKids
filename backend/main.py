import os
import re
import jwt
import datetime
import bcrypt
import tempfile
import shutil
from typing import Optional

from fastapi import FastAPI, UploadFile, File, Form, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from sqlalchemy import create_engine, Column, Integer, String, Float, Boolean, ForeignKey, DateTime
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker, Session

import whisper
import librosa
import soundfile as sf
import jiwer

# ==========================================
# CONFIGURACIÓN DE BASE DE DATOS Y DIRECTORIOS
# ==========================================
DATABASE_URL = "sqlite:///./speechkids.db"
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

# Directorios de Almacenamiento
DIRECTORIO_DATASET = "dataset_speechkids"
os.makedirs(DIRECTORIO_DATASET, exist_ok=True)

# Configuración de seguridad JWT
JWT_SECRET = "TU_SECRETO_SUPER_SEGURO_PARA_SPEECHKIDS_2026"
JWT_ALGORITHM = "HS256"

# ==========================================
# INICIALIZAR MOTOR WHISPER
# ==========================================
print("🧠 Cargando Cerebro IA (Whisper modelo 'base')...")
modelo_whisper = whisper.load_model("base")
print("✅ ¡Modelo cargado y listo para escuchar con precisión!")

# ==========================================
# MODELOS DE BASE DE DATOS (TABLAS SQLITE)
# ==========================================
class UsuarioDB(Base):
    __tablename__ = "usuarios"
    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)
    fecha_registro = Column(DateTime, default=datetime.datetime.utcnow)

class HistorialClinicoDB(Base):
    __tablename__ = "historial_clinico"
    id = Column(Integer, primary_key=True, index=True)
    usuario_id = Column(Integer, ForeignKey("usuarios.id"), nullable=False)
    palabra = Column(String, nullable=False)
    transcripcion = Column(String, nullable=False)
    es_correcto = Column(Boolean, nullable=False)
    tasa_error = Column(Float, nullable=False)  # CER% real
    substitutions = Column(Integer, default=0)
    deletions = Column(Integer, default=0)
    insertions = Column(Integer, default=0)
    diagnostico = Column(String, nullable=False)
    fonema = Column(String, nullable=False)      
    ruta_audio = Column(String, nullable=False)   
    fecha_intento = Column(DateTime, default=datetime.datetime.utcnow)

Base.metadata.create_all(bind=engine)

# ==========================================
# ESQUEMAS DE VALIDACIÓN DE DATOS (PYDANTIC)
# ==========================================
class RegistroUsuario(BaseModel):
    nombre: str
    email: EmailStr
    password: str

class LoginUsuario(BaseModel):
    email: EmailStr
    password: str

# ==========================================
# DEPENDENCIAS Y SEGURIDAD JWT
# ==========================================
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def obtener_usuario_actual(token: str, db: Session = Depends(get_db)):
    try:
        token_limpio = token.strip().replace('"', '')
        payload = jwt.decode(token_limpio, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        usuario_id = payload.get("sub")
        
        if usuario_id is None:
            raise HTTPException(status_code=401, detail="Token inválido: No contiene identificador de usuario")
            
        usuario = db.query(UsuarioDB).filter(UsuarioDB.id == int(usuario_id)).first()
        if usuario is None:
            raise HTTPException(status_code=401, detail="Usuario no encontrado en el sistema")
            
        return usuario
        
    except Exception as e:
        print(f"🔥 ERROR AL AUDITAR TOKEN: {type(e).__name__} - {str(e)}")
        raise HTTPException(status_code=401, detail=f"Sesión rechazada: {str(e)}")

# ==========================================
# INICIALIZACIÓN DE API FASTAPI
# ==========================================
app = FastAPI(title="SpeechKids API Profesional", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], 
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==========================================
# RUTAS DE AUTENTICACIÓN
# ==========================================
@app.post("/auth/registrar", status_code=status.HTTP_201_CREATED)
def registrar_usuario(usuario: RegistroUsuario, db: Session = Depends(get_db)):
    existe = db.query(UsuarioDB).filter(UsuarioDB.email == usuario.email).first()
    if existe:
        raise HTTPException(status_code=400, detail="El correo electrónico ya está registrado")
    
    salt = bcrypt.gensalt()
    pwd_hash = bcrypt.hashpw(usuario.password.encode('utf-8'), salt).decode('utf-8')
    
    nuevo_usuario = UsuarioDB(
        nombre=usuario.nombre,
        email=usuario.email,
        password_hash=pwd_hash
    )
    db.add(nuevo_usuario)
    db.commit()
    db.refresh(nuevo_usuario)
    return {"estado": "éxito", "mensaje": "Usuario registrado exitosamente", "id": nuevo_usuario.id}

@app.post("/auth/login")
def login(usuario: LoginUsuario, db: Session = Depends(get_db)):
    db_usuario = db.query(UsuarioDB).filter(UsuarioDB.email == usuario.email).first()
    if not db_usuario:
        raise HTTPException(status_code=400, detail="Credenciales incorrectas")
    
    es_valida = bcrypt.checkpw(usuario.password.encode('utf-8'), db_usuario.password_hash.encode('utf-8'))
    if not es_valida:
        raise HTTPException(status_code=400, detail="Credenciales incorrectas")
    
    expiracion = datetime.datetime.utcnow() + datetime.timedelta(hours=24)
    payload = {
        "sub": str(db_usuario.id), 
        "exp": expiracion
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    
    return {
        "access_token": token,
        "token_type": "bearer",
        "usuario": {
            "id": db_usuario.id,
            "nombre": db_usuario.nombre,
            "email": db_usuario.email
        }
    }

# ==========================================
# NÚCLEO CENTRAL: PROCESAMIENTO, IA Y CLÍNICA
# ==========================================
@app.post("/analizar-voz")
async def analizar_voz(
    audio: UploadFile = File(...),
    palabra_esperada: str = Form(...),
    token: str = Form(...),
    db: Session = Depends(get_db)
):
    # 1. Validación de Seguridad e Identificación del Paciente
    usuario = obtener_usuario_actual(token, db)
    
    # Creamos un archivo temporal seguro para gestionar los bytes de entrada
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
        tmp.write(await audio.read())
        ruta_temporal = tmp.name

    try:
        # --- FASE 1: SENTIDOS (Limpieza Acústica Avanzada + Colchón de Tiempo) ---
        y, sr = librosa.load(ruta_temporal, sr=16000, mono=True)
        
        # Recorte adaptativo del silencio usando un umbral de 10 dB
        _, index = librosa.effects.trim(y, top_db=10, frame_length=2048, hop_length=512)
        
        # Aplicamos el colchón (Padding) de 300 ms al inicio y final para cuidar los fonemas clave
        margen_segundos = 0.3
        margen_muestras = int(margen_segundos * sr)
        inicio = max(0, index[0] - margen_muestras)
        fin = min(len(y), index[1] + margen_muestras)
        
        y_limpio = y[inicio:fin]
        if len(y_limpio) > 0:
            y_limpio = librosa.util.normalize(y_limpio)
            
        # Sobrescribimos el archivo temporal listo y procesado en formato óptimo de audio
        sf.write(ruta_temporal, y_limpio, sr)

        # --- FASE 2: CEREBRO (Inferencia Guiada con Whisper) ---
        palabra_objetivo = palabra_esperada.lower().strip()
        prompt_contexto = f"Esta es una prueba de pronunciación infantil. El niño intentará decir la palabra aislada: {palabra_objetivo}."

        resultado = modelo_whisper.transcribe(
            ruta_temporal,
            language="es",
            temperature=0.0,  # Evitamos que la IA alucine u otorgue variabilidad
            condition_on_previous_text=False,
            initial_prompt=prompt_contexto
        )
        # Limpieza básica del texto inferido por Whisper
        texto_capturado = resultado["text"].strip().lower().replace(".", "").replace(",", "")
        if not texto_capturado:
            texto_capturado = "[silencio]"

        # --- FASE 3: CLÍNICA (Cálculo Numérico de Métricas WER/CER con Jiwer) ---
        medidas = jiwer.process_characters(palabra_objetivo, texto_capturado)
        tasa_error_porcentaje = round(medidas.cer * 100, 1)

        es_correcto = (tasa_error_porcentaje == 0.0)
        mensaje_feedback = "¡Excelente! 🌟" if es_correcto else "¡Buen intento! Vamos a practicarla de nuevo 💪"

        # Clasificador Inteligente de Trastornos Fonéticos Basado en Reglas Clínicas
        diagnostico_fonetico = "Correcto 🌟" if es_correcto else "Ninguno"
        
        if not es_correcto and texto_capturado != "[silencio]":
            # Análisis detallado de Rotacismo (Dificultades con la R)
            if "r" in palabra_objetivo and "r" not in texto_capturado:
                if "l" in texto_capturado:
                    diagnostico_fonetico = "Rotacismo (Sustitución de R por L)"
                elif "d" in texto_capturado:
                    diagnostico_fonetico = "Rotacismo (Sustitución de R por D)"
                else:
                    diagnostico_fonetico = "Rotacismo (Omisión del fonema R)"
            
            # Análisis detallado de Sigmatismo (Dificultades con la S)
            elif "s" in palabra_objetivo and "s" not in texto_capturado:
                diagnostico_fonetico = "Sigmatismo (Omisión/Alteración de la S)"
            
            # Análisis detallado de Lambdacismo (Dificultades con la L)
            elif "l" in palabra_objetivo and "l" not in texto_capturado:
                if "r" in texto_capturado:
                    diagnostico_fonetico = "Lambdacismo (Sustitución de L por R)"
                else:
                    diagnostico_fonetico = "Lambdacismo (Omisión del fonema L)"
                    
        elif texto_capturado == "[silencio]":
            diagnostico_fonetico = "No se detectó emisión de voz o volumen demasiado bajo."

        # Identificar el fonema principal evaluado según el banco de palabras
        fonema_objetivo = "Neutro"
        if "r" in palabra_objetivo: fonema_objetivo = "R"
        elif "s" in palabra_objetivo: fonema_objetivo = "S"
        elif "l" in palabra_objetivo: fonema_objetivo = "L"
        
# --- FASE 4: MEMORIA (Persistencia Relacional y Dataset Personalizado) ---
        fecha_hora = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        texto_limpio_para_archivo = re.sub(r'\s+', '_', texto_capturado) if texto_capturado else "silencio"
        
        # 1. Limpiamos el nombre del usuario para que sea seguro en carpetas (sin espacios ni acentos)
        import unicodedata
        nombre_limpio = unicodedata.normalize('NFKD', usuario.nombre).encode('ASCII', 'ignore').decode('utf-8')
        nombre_seguro = re.sub(r'[^a-zA-Z0-9]', '', nombre_limpio)
        
        # 2. Creamos la ruta dinámica: storage/Nombre_ID/
        carpeta_usuario = os.path.join("storage", f"{nombre_seguro}_{usuario.id}")
        os.makedirs(carpeta_usuario, exist_ok=True)
        
        # 3. Guardamos el archivo físico estructurado en su carpeta
        nombre_archivo_final = f"{palabra_objetivo}_{texto_limpio_para_archivo}_{fecha_hora}.wav"
        ruta_guardado_dataset = os.path.join(carpeta_usuario, nombre_archivo_final)
        shutil.copy(ruta_temporal, ruta_guardado_dataset)

        # 4. Registro formal en la base de datos local SQLite
        registro_clinico = HistorialClinicoDB(
            usuario_id=usuario.id,
            palabra=palabra_objetivo,
            transcripcion=texto_capturado,
            es_correcto=es_correcto,
            tasa_error=tasa_error_porcentaje,
            substitutions=medidas.substitutions,
            deletions=medidas.deletions,
            insertions=medidas.insertions,
            diagnostico=diagnostico_fonetico,
            fonema=fonema_objetivo,
            ruta_audio=ruta_guardado_dataset # Ahora guarda la nueva ruta en la base de datos
        )
        db.add(registro_clinico)
        db.commit()
        db.refresh(registro_clinico)

        # Respuesta estructurada JSON enriquecida para el Frontend (React)
        return {
            "estado": "éxito",
            "palabra_esperada": palabra_objetivo,
            "transcripcion_cruda": texto_capturado,
            "es_correcto": es_correcto,
            "mensaje_feedback": mensaje_feedback,
            "diagnostico_fonetico": diagnostico_fonetico,
            "metricas": {
                "S": medidas.substitutions,
                "D": medidas.deletions,
                "I": medidas.insertions,
                "tasa_error": tasa_error_porcentaje
            }
        }

    except Exception as e:
        print(f"🔥 Error en el pipeline de análisis de voz: {str(e)}")
        return {"estado": "error", "error": str(e)}
        
    finally:
        # Limpieza obligatoria del archivo temporal intermedio para optimizar almacenamiento en el servidor
        if os.path.exists(ruta_temporal):
            os.remove(ruta_temporal)

# ==========================================
# RUTA AVANZADA: ANALÍTICA CLÍNICA ADAPTATIVA
# ==========================================
@app.get("/usuario/perfil-clinico")
def obtener_perfil_clinico(token: str, db: Session = Depends(get_db)):
    usuario = obtener_usuario_actual(token, db)
    historial = db.query(HistorialClinicoDB).filter(HistorialClinicoDB.usuario_id == usuario.id).all()
    
    conteo_errores = {"R": 0, "S": 0, "L": 0}
    total_intentos = len(historial)
    
    for registro in historial:
        if not registro.es_correcto and registro.fonema in conteo_errores:
            conteo_errores[registro.fonema] += 1
            
    fonema_mas_fallado = max(conteo_errores, key=conteo_errores.get)
    
    return {
        "paciente": usuario.nombre,
        "total_ejercicios_realizados": total_intentos,
        "conteo_errores_por_fonema": conteo_errores,
        "fonema_critico": fonema_mas_fallado if conteo_errores[fonema_mas_fallado] > 0 else "Ninguno",
        "recomendacion_terapeutica": f"Enfocar el 70% de la próxima sesión práctica lúdica en el fonema /{fonema_mas_fallado}/" if conteo_errores[fonema_mas_fallado] > 0 else "¡Excelente progreso! Continuar con el mantenimiento de fonemas mixtos."
    }