import React, { useEffect, useState } from 'react';
import {
  Gamepad2,
  Keyboard,
  QrCode,
  RefreshCw,
  Smartphone,
  Vibrate,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ControlModality,
  GamepadButtonBindings,
  GamepadSettings,
  GamepadStatus,
  KeyboardBindings,
  MobilePairingInfo,
} from '../types/controls';
import { InputManager } from '../controls/InputManager';

interface ControlSettingsModalProps {
  inputManager: InputManager;
  onClose: () => void;
}

const KEY_LABELS: Array<{ action: keyof KeyboardBindings; label: string }> = [
  { action: 'forward', label: 'Acelerar' },
  { action: 'backward', label: 'Frenar / Reversa' },
  { action: 'left', label: 'Girar izquierda' },
  { action: 'right', label: 'Girar derecha' },
  { action: 'drift', label: 'Derrape' },
  { action: 'handbrake', label: 'Freno de mano' },
  { action: 'camera', label: 'Cambiar cámara' },
  { action: 'reality', label: 'Cambio de realidad' },
  { action: 'reset', label: 'Reubicar' },
  { action: 'pause', label: 'Pausa' },
];

const XBOX_LABELS: Array<{ action: keyof GamepadButtonBindings; label: string }> = [
  { action: 'drift', label: 'Derrape' },
  { action: 'handbrake', label: 'Freno de mano' },
  { action: 'camera', label: 'Cambiar cámara' },
  { action: 'reality', label: 'Cambio de realidad' },
  { action: 'pause', label: 'Pausa' },
  { action: 'reset', label: 'Reubicar' },
];

function formatKeyCode(code: string): string {
  return code
    .replace(/^Key/, '')
    .replace(/^Arrow/, 'Flecha ')
    .replace('Space', 'Espacio')
    .replace('ShiftLeft', 'Shift Izq')
    .replace('ShiftRight', 'Shift Der');
}

function formatXboxButton(idx: number): string {
  const names: Record<number, string> = {
    0: 'Botón A',
    1: 'Botón B',
    2: 'Botón X',
    3: 'Botón Y',
    4: 'LB',
    5: 'RB',
    6: 'LT',
    7: 'RT',
    8: 'View / Back',
    9: 'Menu / Start',
    10: 'L3',
    11: 'R3',
  };
  return names[idx] ?? `Botón ${idx}`;
}

export const ControlSettingsModal: React.FC<ControlSettingsModalProps> = ({
  inputManager,
  onClose,
}) => {
  const [modality, setModality] = useState<ControlModality>(inputManager.getActiveModality());
  const [kbBindings, setKbBindings] = useState<KeyboardBindings>(inputManager.keyboard.getBindings());
  const [capturingKey, setCapturingKey] = useState<keyof KeyboardBindings | null>(null);

  const [gpStatus, setGpStatus] = useState<GamepadStatus>(inputManager.gamepad.getStatus());
  const [gpSettings, setGpSettings] = useState<GamepadSettings>(inputManager.gamepad.getSettings());
  const [capturingButton, setCapturingButton] = useState<keyof GamepadButtonBindings | null>(null);

  const [pairing, setPairing] = useState<MobilePairingInfo>(inputManager.getPairingInfo());
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    const unsubMod = inputManager.onModalityChange(setModality);
    const unsubGp = inputManager.gamepad.onStatusChange(setGpStatus);
    const unsubMob = inputManager.onPairingChange(setPairing);
    return () => {
      unsubMod();
      unsubGp();
      unsubMob();
      inputManager.keyboard.cancelKeyCapture();
      inputManager.gamepad.cancelButtonCapture();
    };
  }, [inputManager]);

  // Poll gamepad while modal is open so interactive Xbox button rebinding works even when paused
  useEffect(() => {
    if (!capturingButton) return;
    const id = window.setInterval(() => {
      inputManager.gamepad.poll();
    }, 30);
    return () => clearInterval(id);
  }, [capturingButton, inputManager]);

  const handleSelectModality = (next: ControlModality) => {
    inputManager.setActiveModality(next);
  };

  const startKeyCapture = (action: keyof KeyboardBindings) => {
    setCapturingKey(action);
    inputManager.keyboard.captureNextKey((code) => {
      inputManager.keyboard.setBinding(action, code);
      setKbBindings(inputManager.keyboard.getBindings());
      setCapturingKey(null);
    });
  };

  const startButtonCapture = (action: keyof GamepadButtonBindings) => {
    setCapturingButton(action);
    inputManager.gamepad.captureNextButton((btnIdx) => {
      inputManager.gamepad.setButtonBinding(action, btnIdx);
      setGpSettings(inputManager.gamepad.getSettings());
      setCapturingButton(null);
    });
  };

  const handleCopyUrl = async () => {
    const url = pairing.connectUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#040509]/85 p-4 md:p-6">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-[#090c14] border border-white/15 rounded-lg shadow-2xl text-[#eef2f6]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wider text-[#eef2f6]">
              CONTROL SETTINGS
            </h2>
            <p className="text-xs text-[#8f9eb3] mt-0.5">
              Selecciona y configura la modalidad de conducción activa
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#9fb0c4] hover:text-white bg-white/5 hover:bg-white/10 rounded transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Modality Selector */}
          <div>
            <div className="text-xs font-mono-tech text-[#8f9eb3] mb-2.5">
              MODALIDAD DE CONTROL ACTIVA
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {[
                {
                  id: 'keyboard' as ControlModality,
                  title: 'Keyboard',
                  sub: 'Teclado PC',
                  icon: Keyboard,
                  status: 'Disponible',
                },
                {
                  id: 'xbox' as ControlModality,
                  title: 'Xbox Controller',
                  sub: 'USB / Bluetooth',
                  icon: Gamepad2,
                  status: gpStatus.connected ? 'Conectado' : 'No detectado',
                },
                {
                  id: 'mobile-motion' as ControlModality,
                  title: 'Mobile Motion',
                  sub: 'Volante Giroscopio QR',
                  icon: Smartphone,
                  status: pairing.status === 'paired' ? 'Emparejado' : 'Requiere QR',
                },
                {
                  id: 'mobile-touch' as ControlModality,
                  title: 'Mobile Touch',
                  sub: 'Táctil Inalámbrico QR',
                  icon: QrCode,
                  status: pairing.status === 'paired' ? 'Emparejado' : 'Requiere QR',
                },
              ].map((item) => {
                const Icon = item.icon;
                const active = modality === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectModality(item.id)}
                    className={`flex flex-col items-start p-3.5 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0b1f18] border-[#00ff9d] text-white'
                        : 'bg-[#0d111c] border-white/10 hover:border-white/25 text-[#c8d4e3]'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-2">
                      <Icon className={`w-4 h-4 ${active ? 'text-[#00ff9d]' : 'text-[#8f9eb3]'}`} />
                      <span
                        className={`text-[11px] font-mono-tech ${
                          active ? 'text-[#00ff9d]' : 'text-[#7f8fa6]'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="font-display text-sm font-bold">{item.title}</div>
                    <div className="text-xs text-[#8f9eb3] mt-0.5">{item.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 1: Keyboard Settings */}
          {modality === 'keyboard' && (
            <div className="bg-[#0d111c] border border-white/10 rounded p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#eef2f6]">
                    Asignación de teclas
                  </h3>
                  <p className="text-xs text-[#8f9eb3]">
                    Haz clic en una tecla y presiona la nueva tecla para reasignarla.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setKbBindings(inputManager.keyboard.resetBindings())}
                  className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-xs text-[#c8d4e3] cursor-pointer"
                >
                  Restablecer
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {KEY_LABELS.map(({ action, label }) => {
                  const isCapturing = capturingKey === action;
                  return (
                    <div
                      key={action}
                      className="flex items-center justify-between px-3 py-2 bg-[#07090f] border border-white/8 rounded"
                    >
                      <span className="text-xs text-[#c8d4e3]">{label}</span>
                      <button
                        type="button"
                        onClick={() => startKeyCapture(action)}
                        className={`px-2.5 py-1 text-xs font-mono-tech rounded border cursor-pointer ${
                          isCapturing
                            ? 'bg-[#00ff9d]/20 border-[#00ff9d] text-[#00ff9d]'
                            : 'bg-[#121726] border-white/15 text-[#eef2f6] hover:border-white/30'
                        }`}
                      >
                        {isCapturing ? 'Pulsa una tecla...' : formatKeyCode(kbBindings[action])}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section 2: Xbox Controller Settings */}
          {modality === 'xbox' && (
            <div className="bg-[#0d111c] border border-white/10 rounded p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#eef2f6]">
                    Estado del mando Xbox
                  </h3>
                  <p className="text-xs font-mono-tech mt-1 text-[#9fb0c4]">
                    {gpStatus.connected
                      ? `Conectado: ${gpStatus.id ?? 'Mando estándar'}`
                      : 'Conecta un mando Xbox por USB o Bluetooth y pulsa cualquier botón.'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => inputManager.gamepad.triggerVibration(0.8, 0.5, 220)}
                    disabled={!gpStatus.connected || !gpStatus.vibrationSupported}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121726] border border-white/15 rounded text-xs text-[#dce4ee] disabled:opacity-40 cursor-pointer"
                  >
                    <Vibrate className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span>Probar vibración</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGpSettings(inputManager.gamepad.resetSettings())}
                    className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-xs text-[#c8d4e3] cursor-pointer"
                  >
                    Restablecer
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="flex justify-between text-xs text-[#c8d4e3] mb-1.5">
                    <span>Zona muerta joystick</span>
                    <span className="font-mono-tech text-[#00ff9d]">
                      {Math.round(gpSettings.deadzone * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.02}
                    max={0.35}
                    step={0.01}
                    value={gpSettings.deadzone}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      inputManager.gamepad.updateSettings({ deadzone: val });
                      setGpSettings(inputManager.gamepad.getSettings());
                    }}
                    className="w-full accent-[#00ff9d]"
                  />
                </div>

                <div>
                  <label className="flex justify-between text-xs text-[#c8d4e3] mb-1.5">
                    <span>Sensibilidad dirección</span>
                    <span className="font-mono-tech text-[#00ff9d]">
                      {gpSettings.sensitivity.toFixed(2)}x
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.05}
                    value={gpSettings.sensitivity}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      inputManager.gamepad.updateSettings({ sensitivity: val });
                      setGpSettings(inputManager.gamepad.getSettings());
                    }}
                    className="w-full accent-[#00ff9d]"
                  />
                </div>

                <div className="flex items-center justify-between bg-[#07090f] border border-white/10 rounded px-3.5 py-2">
                  <span className="text-xs text-[#c8d4e3]">Vibración háptica</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !gpSettings.vibrationEnabled;
                      inputManager.gamepad.updateSettings({ vibrationEnabled: next });
                      setGpSettings(inputManager.gamepad.getSettings());
                    }}
                    className={`px-3 py-1 rounded text-xs font-mono-tech border cursor-pointer ${
                      gpSettings.vibrationEnabled
                        ? 'bg-[#00ff9d]/15 border-[#00ff9d] text-[#00ff9d]'
                        : 'bg-white/5 border-white/15 text-[#8f9eb3]'
                    }`}
                  >
                    {gpSettings.vibrationEnabled ? 'Activa' : 'Desactivada'}
                  </button>
                </div>
              </div>

              <div className="text-xs text-[#8f9eb3]">
                Gatillos fijos: <strong className="text-[#eef2f6]">RT</strong> Acelerar ·{' '}
                <strong className="text-[#eef2f6]">LT</strong> Frenar ·{' '}
                <strong className="text-[#eef2f6]">Stick Izquierdo</strong> Dirección
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {XBOX_LABELS.map(({ action, label }) => {
                  const isCapturing = capturingButton === action;
                  return (
                    <div
                      key={action}
                      className="flex items-center justify-between px-3 py-2 bg-[#07090f] border border-white/8 rounded"
                    >
                      <span className="text-xs text-[#c8d4e3]">{label}</span>
                      <button
                        type="button"
                        onClick={() => startButtonCapture(action)}
                        className={`px-2.5 py-1 text-xs font-mono-tech rounded border cursor-pointer ${
                          isCapturing
                            ? 'bg-[#00ff9d]/20 border-[#00ff9d] text-[#00ff9d]'
                            : 'bg-[#121726] border-white/15 text-[#eef2f6]'
                        }`}
                      >
                        {isCapturing
                          ? 'Pulsa botón del mando...'
                          : formatXboxButton(gpSettings.bindings[action])}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Section 3: Mobile QR Pairing (Motion / Touch) */}
          <div className="bg-[#0d111c] border border-white/10 rounded p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#eef2f6]">
                  CONECTAR TELÉFONO
                </h3>
                <p className="text-xs text-[#8f9eb3] mt-0.5">
                  Empareja tu móvil en la misma red Wi-Fi mediante código QR temporal para usarlo
                  como volante o mando táctil.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {pairing.status === 'idle' ||
                pairing.status === 'expired' ||
                pairing.status === 'disconnected' ||
                pairing.status === 'error' ? (
                  <button
                    type="button"
                    onClick={() => void inputManager.startMobilePairing()}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-xs tracking-wide rounded transition-colors cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>CONECTAR TELÉFONO</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void inputManager.startMobilePairing()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#121726] hover:bg-[#1a2236] border border-white/15 text-xs text-[#dce4ee] rounded cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Nuevo QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => inputManager.closeMobileSession(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#2a0a14] border border-[#ff1e42]/50 text-xs text-[#ff8da1] rounded cursor-pointer"
                    >
                      <WifiOff className="w-3.5 h-3.5" />
                      <span>Desconectar</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {pairing.status !== 'idle' && (
              <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5 items-center pt-3 border-t border-white/10">
                <div className="flex items-center justify-center bg-[#07090f] border border-white/12 rounded p-3 min-h-[190px]">
                  {pairing.qrDataUrl ? (
                    <img
                      src={pairing.qrDataUrl}
                      alt="Código QR para conectar el teléfono"
                      className="w-44 h-44 object-contain"
                    />
                  ) : (
                    <span className="text-xs font-mono-tech text-[#8f9eb3]">
                      Generando QR...
                    </span>
                  )}
                </div>

                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-mono-tech">
                    {pairing.status === 'paired' ? (
                      <>
                        <Wifi className="w-4 h-4 text-[#00ff9d]" />
                        <span className="text-[#00ff9d] font-semibold">
                          Conectado: {pairing.deviceLabel ?? 'Teléfono'} (
                          {pairing.mobileSubMode === 'motion' ? 'Volante Movimiento' : 'Táctil'})
                        </span>
                      </>
                    ) : pairing.status === 'waiting' ? (
                      <span className="text-[#c4b5fd]">
                        Esperando escaneo desde el teléfono...
                      </span>
                    ) : pairing.status === 'expired' ? (
                      <span className="text-[#ff4d6d]">
                        El código QR ha caducado. Genera uno nuevo.
                      </span>
                    ) : pairing.status === 'error' ? (
                      <span className="text-[#ff4d6d]">{pairing.errorMessage}</span>
                    ) : (
                      <span className="text-[#ff8da1]">Teléfono desconectado (estado seguro).</span>
                    )}
                  </div>

                  {pairing.connectUrl && (
                    <div className="space-y-1.5">
                      <div className="text-xs text-[#8f9eb3]">
                        Enlace directo de sesión (caduca automáticamente):
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-[11px] font-mono-tech bg-[#07090f] border border-white/10 rounded px-2.5 py-1.5 text-[#a5b4c7] truncate">
                          {pairing.connectUrl}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyUrl()}
                          className="px-3 py-1.5 bg-[#121726] border border-white/15 rounded text-xs text-[#eef2f6] cursor-pointer whitespace-nowrap"
                        >
                          {copiedUrl ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>
                  )}

                  {pairing.lanUrl && pairing.lanUrl !== pairing.connectUrl && (
                    <div className="text-[11px] font-mono-tech text-[#7f8fa6]">
                      URL Wi-Fi local detectada: {pairing.lanUrl}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
