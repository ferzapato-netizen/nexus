import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Hand,
  Pause,
  Power,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  MobileClientSnapshot,
  MobileControllerClient,
} from '../controls/MobileControllerClient';

export const MobileControllerPage: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const sessionId = params.get('s') ?? '';
  const authToken = params.get('t') ?? '';

  const clientRef = useRef<MobileControllerClient | null>(null);
  const [snap, setSnap] = useState<MobileClientSnapshot | null>(null);
  const [isPortrait, setIsPortrait] = useState(
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );

  useEffect(() => {
    const onResize = () => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const client = new MobileControllerClient(sessionId, authToken);
    clientRef.current = client;
    const unsub = client.onChange((s) => setSnap(s));
    client.connect();

    return () => {
      unsub();
      client.dispose();
      clientRef.current = null;
    };
  }, [sessionId, authToken]);

  if (!snap) return null;

  const client = clientRef.current;
  const isPaired = snap.status === 'paired';
  const needsIosPermission =
    snap.mode === 'motion' &&
    snap.motion.supported &&
    snap.motion.permissionState === 'unknown';
  const steerPercent = Math.round(snap.steer * 100);
  const tiltDeg = Math.round(snap.motion.relativeAngleDeg);

  return (
    <div className="w-screen h-screen bg-[#05060a] text-[#eef2f6] flex flex-col justify-between p-3 sm:p-4 select-none touch-none overflow-hidden">
      {/* Top Status & Utility Bar */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display font-bold text-sm tracking-wider text-[#eef2f6] whitespace-nowrap">
            NEXUS // CONTROL
          </span>
          <span
            className={`text-xs font-mono-tech whitespace-nowrap ${
              isPaired ? 'text-[#00ff9d]' : 'text-[#ff4d6d]'
            }`}
          >
            {snap.status === 'paired'
              ? 'Conectado'
              : snap.status === 'connecting'
                ? 'Conectando...'
                : 'Desconectado'}
          </span>
          {snap.wakeLockActive && (
            <span className="hidden sm:inline text-[11px] font-mono-tech text-[#8e9bb0]">
              Pantalla activa
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Switch Motion vs Touch */}
          <button
            type="button"
            onClick={() => client?.setMode(snap.mode === 'motion' ? 'touch' : 'motion')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#121622] border border-[#7e5bef]/50 text-xs font-medium text-[#d8ccff] rounded active:scale-95 whitespace-nowrap"
          >
            {snap.mode === 'motion' ? (
              <>
                <Compass className="w-3.5 h-3.5 text-[#00ff9d]" />
                <span>Volante</span>
              </>
            ) : (
              <>
                <Hand className="w-3.5 h-3.5 text-[#00ff9d]" />
                <span>Táctil</span>
              </>
            )}
          </button>

          {snap.mode === 'motion' && (
            <button
              type="button"
              onClick={() => client?.calibrateSteering()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#121622] border border-white/15 text-xs font-medium text-[#00ff9d] rounded active:scale-95 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Calibrar</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => client?.sendAction('camera')}
            aria-label="Cambiar cámara"
            className="p-2 bg-[#121622] border border-white/15 rounded text-[#c5d0df] active:scale-95"
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => client?.sendAction('reality')}
            aria-label="Realidad"
            className="p-2 bg-[#121622] border border-[#7e5bef]/45 rounded text-[#c4b5fd] active:scale-95"
          >
            <Sparkles className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => client?.sendAction('pause')}
            aria-label="Pausa"
            className="p-2 bg-[#121622] border border-white/15 rounded text-[#c5d0df] active:scale-95"
          >
            <Pause className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => client?.disconnect()}
            aria-label="Desconectar"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#2a0a14] border border-[#ff1e42]/50 text-xs font-medium text-[#ff8da1] rounded active:scale-95 whitespace-nowrap"
          >
            <Power className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Salir</span>
          </button>
        </div>
      </header>

      {/* Portrait recommendation notice */}
      {isPortrait && isPaired && (
        <div className="bg-[#121622] border border-[#7e5bef]/50 rounded px-3 py-2 text-center text-xs text-[#d6dcff]">
          Gira el teléfono en horizontal para usar el volante con mayor comodidad.
        </div>
      )}

      {/* Error / Ended Overlay */}
      {!isPaired && snap.status !== 'connecting' ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
          <h2 className="font-display text-xl font-bold text-[#ff4d6d] mb-2">
            Sesión no disponible
          </h2>
          <p className="text-sm text-[#9fb0c4] max-w-sm mb-4">
            {snap.reason ?? 'Se perdió la conexión con el ordenador.'}
          </p>
        </div>
      ) : (
        <>
          {/* Center Steering Wheel & Tilt Telemetry */}
          <div className="flex flex-col items-center justify-center py-1 gap-1.5">
            {needsIosPermission && (
              <button
                type="button"
                onClick={() => void client?.activateMotionSensors()}
                className="px-4 py-2 bg-[#00ff9d] text-[#05060a] font-display font-bold text-xs tracking-wide rounded mb-1 active:scale-95"
              >
                Activar sensores de movimiento (Giroscopio)
              </button>
            )}

            {snap.mode === 'motion' && !snap.motion.supported && (
              <span className="text-xs text-[#ff8da1]">
                Sensores no disponibles en este navegador. Usa el modo táctil.
              </span>
            )}

            <div className="flex items-center gap-6 text-xs font-mono-tech text-[#9fb0c4]">
              <span>
                Dirección:{' '}
                <strong className="text-[#00ff9d]">
                  {steerPercent === 0
                    ? 'CENTRO'
                    : steerPercent < 0
                      ? `IZQ ${Math.abs(steerPercent)}%`
                      : `DER ${steerPercent}%`}
                </strong>
              </span>
              {snap.mode === 'motion' && (
                <span>
                  Inclinación: <strong className="text-[#c4b5fd]">{tiltDeg}°</strong>
                </span>
              )}
            </div>

            {/* Visual steering angle bar */}
            <div className="relative w-full max-w-md h-3 bg-[#10141e] border border-white/15 rounded overflow-hidden">
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/30" />
              <div
                className="absolute top-0 bottom-0 w-3 -ml-1.5 bg-[#00ff9d] rounded-xs transition-transform duration-75"
                style={{ left: `${50 + snap.steer * 46}%` }}
              />
            </div>
          </div>

          {/* Main Ergonomic Thumb Zones */}
          <div className="flex-1 grid grid-cols-2 gap-3 sm:gap-5 pt-2 min-h-[160px]">
            {/* LEFT THUMB ZONE */}
            <div className="flex gap-2.5 h-full">
              {snap.mode === 'touch' ? (
                <>
                  <button
                    type="button"
                    onPointerDown={() => client?.setTouchSteer('left', true)}
                    onPointerUp={() => client?.setTouchSteer('left', false)}
                    onPointerCancel={() => client?.setTouchSteer('left', false)}
                    onPointerLeave={() => client?.setTouchSteer('left', false)}
                    className="flex-1 flex flex-col items-center justify-center bg-[#0d111a] active:bg-[#00ff9d]/20 border border-white/15 active:border-[#00ff9d] rounded-lg text-[#eef2f6]"
                  >
                    <ChevronLeft className="w-10 h-10 text-[#00ff9d]" />
                    <span className="font-display text-xs font-bold tracking-wider mt-1">
                      IZQUIERDA
                    </span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={() => client?.setTouchSteer('right', true)}
                    onPointerUp={() => client?.setTouchSteer('right', false)}
                    onPointerCancel={() => client?.setTouchSteer('right', false)}
                    onPointerLeave={() => client?.setTouchSteer('right', false)}
                    className="flex-1 flex flex-col items-center justify-center bg-[#0d111a] active:bg-[#00ff9d]/20 border border-white/15 active:border-[#00ff9d] rounded-lg text-[#eef2f6]"
                  >
                    <ChevronRight className="w-10 h-10 text-[#00ff9d]" />
                    <span className="font-display text-xs font-bold tracking-wider mt-1">
                      DERECHA
                    </span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onPointerDown={() => client?.setBrake(true)}
                  onPointerUp={() => client?.setBrake(false)}
                  onPointerCancel={() => client?.setBrake(false)}
                  onPointerLeave={() => client?.setBrake(false)}
                  className={`flex-1 flex flex-col items-center justify-center border rounded-lg transition-colors ${
                    snap.brake > 0
                      ? 'bg-[#ff1e42]/30 border-[#ff1e42] text-white'
                      : 'bg-[#160b11] border-[#ff1e42]/45 text-[#ff9bb0]'
                  }`}
                >
                  <span className="font-display text-xl font-bold tracking-wider">FRENO</span>
                  <span className="text-[11px] font-mono-tech mt-1 opacity-80">REVERSA</span>
                </button>
              )}
            </div>

            {/* RIGHT THUMB ZONE */}
            <div className="flex gap-2.5 h-full">
              {snap.mode === 'touch' && (
                <button
                  type="button"
                  onPointerDown={() => client?.setBrake(true)}
                  onPointerUp={() => client?.setBrake(false)}
                  onPointerCancel={() => client?.setBrake(false)}
                  onPointerLeave={() => client?.setBrake(false)}
                  className={`w-28 sm:w-32 flex flex-col items-center justify-center border rounded-lg ${
                    snap.brake > 0
                      ? 'bg-[#ff1e42]/30 border-[#ff1e42] text-white'
                      : 'bg-[#160b11] border-[#ff1e42]/45 text-[#ff9bb0]'
                  }`}
                >
                  <span className="font-display text-base font-bold">FRENO</span>
                </button>
              )}

              <button
                type="button"
                onPointerDown={() => client?.setDrift(true)}
                onPointerUp={() => client?.setDrift(false)}
                onPointerCancel={() => client?.setDrift(false)}
                onPointerLeave={() => client?.setDrift(false)}
                className={`w-28 sm:w-36 flex flex-col items-center justify-center border rounded-lg transition-colors ${
                  snap.drift
                    ? 'bg-[#7e5bef]/35 border-[#a78bfa] text-white'
                    : 'bg-[#120e21] border-[#7e5bef]/45 text-[#c4b5fd]'
                }`}
              >
                <span className="font-display text-base font-bold tracking-wider">DERRAPE</span>
              </button>

              <button
                type="button"
                onPointerDown={() => client?.setThrottle(true)}
                onPointerUp={() => client?.setThrottle(false)}
                onPointerCancel={() => client?.setThrottle(false)}
                onPointerLeave={() => client?.setThrottle(false)}
                className={`flex-1 flex flex-col items-center justify-center border rounded-lg transition-colors ${
                  snap.throttle > 0
                    ? 'bg-[#00ff9d]/30 border-[#00ff9d] text-white'
                    : 'bg-[#081712] border-[#00ff9d]/50 text-[#00ff9d]'
                }`}
              >
                <span className="font-display text-xl font-bold tracking-wider">ACELERAR</span>
                <span className="text-[11px] font-mono-tech mt-1 opacity-80">PROPULSIÓN</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
