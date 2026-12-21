import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RotateCcw, RotateCw, Save, X } from 'lucide-react';
import {
  DEFAULT_GLB_NORMALIZATION,
  ForwardAxis,
  GlbNormalizationConfig,
  ModelLoader,
  RiggedVehicleModel,
} from '../assets3d/ModelLoader';
import { disposeObjectSubtree } from '../engine/disposeObject';

interface GlbImportModalProps {
  initialName: string;
  buffer: ArrayBuffer;
  initialNormalization?: GlbNormalizationConfig;
  isEditing?: boolean;
  onSave: (payload: { name: string; normalization: GlbNormalizationConfig }) => void;
  onCancel: () => void;
}

const FORWARD_AXES: Array<{ id: ForwardAxis; label: string }> = [
  { id: '+z', label: '+Z' },
  { id: '-z', label: '-Z' },
  { id: '+x', label: '+X' },
  { id: '-x', label: '-X' },
];

/**
 * Interactive 3D preview & orientation normalizer for imported .GLB vehicles.
 * Uses a single lightweight WebGLRenderer that is completely disposed on unmount.
 */
export const GlbImportModal: React.FC<GlbImportModalProps> = ({
  initialName,
  buffer,
  initialNormalization,
  isEditing = false,
  onSave,
  onCancel,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<RiggedVehicleModel | null>(null);
  const normRef = useRef<GlbNormalizationConfig>({
    ...DEFAULT_GLB_NORMALIZATION,
    ...initialNormalization,
  });

  const [name, setName] = useState(initialName);
  const [norm, setNorm] = useState<GlbNormalizationConfig>({
    ...DEFAULT_GLB_NORMALIZATION,
    ...initialNormalization,
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [yawOrbit, setYawOrbit] = useState(0.62);

  const yawOrbitRef = useRef(yawOrbit);
  useEffect(() => {
    yawOrbitRef.current = yawOrbit;
  }, [yawOrbit]);

  // Apply normalization changes live without reloading the GLB buffer
  useEffect(() => {
    normRef.current = norm;
    modelRef.current?.applyNormalization?.(norm);
  }, [norm]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let cancelled = false;
    let rafId = 0;

    const width = Math.max(240, container.clientWidth);
    const height = Math.max(220, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);

    // Balanced 3-point preview lighting so dark metallic GLBs read clearly
    scene.add(new THREE.HemisphereLight(0xaec6eb, 0x1c2333, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(6, 9, 7);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x00ff9d, 1.1);
    rim.position.set(-7, 4, -6);
    scene.add(rim);

    // Reference ground grid + unmistakable bright +Z FRENTE arrow indicator
    const grid = new THREE.GridHelper(10, 10, 0x26483e, 0x182132);
    scene.add(grid);

    const frontArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0.06, 0),
      3.55,
      0x00ff9d,
      0.7,
      0.42
    );
    scene.add(frontArrow);

    // Floor label pad marking +Z nose direction
    const noseBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.04, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x00ff9d })
    );
    noseBar.position.set(0, 0.02, 2.55);
    scene.add(noseBar);

    const rearBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.04, 0.14),
      new THREE.MeshBasicMaterial({ color: 0xff1e42 })
    );
    rearBar.position.set(0, 0.02, -2.55);
    scene.add(rearBar);

    const loader = new ModelLoader();
    setLoading(true);
    setLoadError(null);

    loader
      .loadVehicleGLBFromBuffer(buffer, initialNormalization)
      .then((rigged) => {
        if (cancelled) {
          disposeObjectSubtree(rigged.root, { disposeTextures: true });
          return;
        }
        modelRef.current = rigged;
        rigged.applyNormalization?.(normRef.current);
        scene.add(rigged.root);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'El archivo .GLB no es válido o no se pudo leer.'
        );
        setLoading(false);
      });

    const handleResize = () => {
      if (cancelled) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(220, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const animate = () => {
      if (cancelled) return;
      const a = yawOrbitRef.current;
      camera.position.set(Math.sin(a) * 6.8, 2.9, Math.cos(a) * 6.8);
      camera.lookAt(0, 0.72, 0.2);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      if (modelRef.current) {
        scene.remove(modelRef.current.root);
        disposeObjectSubtree(modelRef.current.root, { disposeTextures: true });
        modelRef.current = null;
      }
      disposeObjectSubtree(scene, { disposeTextures: true });
      renderer.renderLists.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // Buffer is intentionally fixed for modal lifetime; initialNormalization applied once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffer]);

  const updateNorm = (partial: Partial<GlbNormalizationConfig>) => {
    setNorm((prev) => ({ ...prev, ...partial }));
  };

  const stepYaw = (deltaDeg: number) => {
    setNorm((prev) => {
      let next = prev.yawOffsetDeg + deltaDeg;
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      return { ...prev, yawOffsetDeg: next };
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#04050a]/92">
      <div className="w-full max-w-4xl bg-[#070a12] border border-white/15 rounded-lg overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold text-[#eef2f6]">
              {isEditing ? 'Ajustar orientación de vehículo .GLB' : 'Importar y calibrar vehículo .GLB'}
            </h2>
            <p className="text-xs text-[#8f9eb3]">
              Alinea la trompa del modelo hacia la flecha verde (<span className="text-[#00ff9d] font-mono-tech">FRENTE +Z</span>) y la parte trasera hacia la barra roja.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded hover:bg-white/10 text-[#9fb0c4] hover:text-white cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* 3D Preview Viewport */}
          <div className="lg:col-span-7 relative bg-[#090d16] min-h-[300px] lg:min-h-[380px]">
            <div ref={mountRef} className="w-full h-full min-h-[300px] lg:min-h-[380px]" />

            <div className="absolute top-3 left-3 flex items-center gap-2 text-[11px] font-mono-tech bg-[#070a12]/90 border border-white/12 px-2.5 py-1 rounded">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#00ff9d]" />
              <span className="text-[#00ff9d]">FRENTE (+Z)</span>
              <span className="text-[#5d6f85]">|</span>
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#ff1e42]" />
              <span className="text-[#ff8da1]">TRASERA (-Z)</span>
            </div>

            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#090d16]/80 text-xs font-mono-tech text-[#00ff9d]">
                Cargando geometría .GLB...
              </div>
            )}

            {loadError && (
              <div className="absolute inset-0 flex items-center justify-center p-6 bg-[#18070e]/92 text-center">
                <div className="space-y-2">
                  <div className="font-display font-bold text-sm text-[#ff8da1]">
                    Error al cargar el modelo
                  </div>
                  <p className="text-xs text-[#d4dfec]">{loadError}</p>
                </div>
              </div>
            )}

            {/* Preview camera orbit slider */}
            <div className="absolute bottom-3 left-3 right-3 flex items-center gap-3 bg-[#070a12]/88 border border-white/10 rounded px-3 py-1.5">
              <span className="text-[11px] font-mono-tech text-[#8f9eb3] whitespace-nowrap">
                Girar vista
              </span>
              <input
                type="range"
                min={-Math.PI}
                max={Math.PI}
                step={0.02}
                value={yawOrbit}
                onChange={(e) => setYawOrbit(Number(e.target.value))}
                className="w-full accent-[#00ff9d] cursor-pointer"
              />
            </div>
          </div>

          {/* Controls */}
          <div className="lg:col-span-5 p-5 space-y-4 border-t lg:border-t-0 lg:border-l border-white/10">
            <div>
              <label className="block text-xs text-[#9fb0c4] mb-1.5">
                Nombre en biblioteca
              </label>
              <input
                type="text"
                maxLength={42}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. NIGHTMARE GT"
                className="w-full px-3 py-2 rounded bg-[#0e1320] border border-white/15 text-sm text-[#eef2f6] focus:outline-none focus:border-[#00ff9d]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#9fb0c4] mb-1.5">
                Eje frontal original del modelo
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {FORWARD_AXES.map((axis) => (
                  <button
                    key={axis.id}
                    type="button"
                    onClick={() => updateNorm({ forwardAxis: axis.id })}
                    className={`py-2 rounded text-xs font-mono-tech border cursor-pointer ${
                      norm.forwardAxis === axis.id
                        ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d] font-bold'
                        : 'bg-[#0e1320] border-white/12 text-[#c8d4e3] hover:border-white/25'
                    }`}
                  >
                    {axis.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#9fb0c4] mb-1.5">
                <span>Ajuste fino de giro (Yaw)</span>
                <span className="font-mono-tech text-[#00ff9d]">{Math.round(norm.yawOffsetDeg)}°</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepYaw(-90)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0e1320] hover:bg-[#172036] border border-white/15 text-xs text-[#eef2f6] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>-90°</span>
                </button>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={norm.yawOffsetDeg}
                  onChange={(e) => updateNorm({ yawOffsetDeg: Number(e.target.value) })}
                  className="flex-1 accent-[#00ff9d] cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => stepYaw(90)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0e1320] hover:bg-[#172036] border border-white/15 text-xs text-[#eef2f6] cursor-pointer whitespace-nowrap"
                >
                  <span>+90°</span>
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#9fb0c4] mb-1.5">
                <span>Escala</span>
                <span className="font-mono-tech text-[#00ff9d]">{norm.scaleMultiplier.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={norm.scaleMultiplier}
                onChange={(e) => updateNorm({ scaleMultiplier: Number(e.target.value) })}
                className="w-full accent-[#00ff9d] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-[#9fb0c4] mb-1.5">
                <span>Altura sobre asfalto (Y)</span>
                <span className="font-mono-tech text-[#00ff9d]">
                  {norm.yOffset >= 0 ? `+${norm.yOffset.toFixed(2)}` : norm.yOffset.toFixed(2)} m
                </span>
              </div>
              <input
                type="range"
                min={-0.8}
                max={0.8}
                step={0.02}
                value={norm.yOffset}
                onChange={(e) => updateNorm({ yOffset: Number(e.target.value) })}
                className="w-full accent-[#00ff9d] cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded bg-[#0e1320] hover:bg-[#161e30] border border-white/15 text-xs text-[#c8d4e3] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={Boolean(loadError) || loading}
                onClick={() =>
                  onSave({
                    name: name.trim() || 'VEHÍCULO GLB',
                    normalization: norm,
                  })
                }
                className="inline-flex items-center gap-2 px-5 py-2 rounded bg-[#00ff9d] hover:bg-[#33ffb1] disabled:opacity-45 text-[#05060a] font-display font-bold text-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Guardar vehículo</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
