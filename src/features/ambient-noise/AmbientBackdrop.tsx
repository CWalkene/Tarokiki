import React from 'react';
import type { AmbientSceneId } from '../../audio/ambientNoiseAudio';

interface AmbientBackdropProps {
  activeScene: AmbientSceneId;
  isPlaying: boolean;
}

interface OrbSpec {
  className: string;
  gradient: string;
  motionClass: string;
}

interface SceneAtmosphere {
  baseColor: string;
  wash: string;
  orbs: OrbSpec[];
  showVinylRings?: boolean;
}

const SCENE_ATMOSPHERES: Record<AmbientSceneId, SceneAtmosphere> = {
  campfire: {
    baseColor: '#110a08',
    wash: 'linear-gradient(180deg, #100908 0%, #170d0a 56%, #1f110c 100%)',
    orbs: [
      {
        className: 'bottom-[-24%] left-[12%] h-[78vh] w-[82vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(226, 118, 62, 0.34) 0%, rgba(186, 82, 44, 0.15) 42%, transparent 72%)',
        motionClass: 'ambient-orb-hearth',
      },
      {
        className: 'right-[-12%] bottom-[-16%] h-[68vh] w-[62vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(242, 178, 124, 0.22) 0%, rgba(204, 114, 76, 0.09) 46%, transparent 72%)',
        motionClass: 'ambient-orb-drift-slow',
      },
      {
        className: 'top-[-18%] left-[-10%] h-[58vh] w-[58vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(168, 110, 96, 0.12) 0%, transparent 68%)',
        motionClass: 'ambient-orb-drift-reverse',
      },
    ],
  },
  forest: {
    baseColor: '#07100d',
    wash: 'linear-gradient(180deg, #060e0b 0%, #0a1813 54%, #0d1f18 100%)',
    orbs: [
      {
        className: 'top-[-22%] right-[-8%] h-[74vh] w-[76vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(164, 218, 196, 0.22) 0%, rgba(96, 166, 140, 0.1) 44%, transparent 72%)',
        motionClass: 'ambient-orb-mist',
      },
      {
        className: 'bottom-[-20%] left-[-12%] h-[72vh] w-[74vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(64, 142, 112, 0.26) 0%, rgba(36, 92, 72, 0.11) 46%, transparent 72%)',
        motionClass: 'ambient-orb-drift-slow',
      },
      {
        className: 'top-[22%] left-[24%] h-[56vh] w-[64vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(190, 224, 206, 0.1) 0%, transparent 68%)',
        motionClass: 'ambient-orb-drift-reverse',
      },
    ],
  },
  ocean: {
    baseColor: '#050b15',
    wash: 'linear-gradient(180deg, #040912 0%, #081323 52%, #0c1d33 100%)',
    orbs: [
      {
        className: 'bottom-[-26%] left-[-8%] h-[74vh] w-[116vw]',
        gradient:
          'radial-gradient(ellipse at 50% 60%, rgba(92, 154, 216, 0.3) 0%, rgba(52, 102, 164, 0.14) 45%, transparent 72%)',
        motionClass: 'ambient-orb-tide',
      },
      {
        className: 'top-[18%] left-[12%] h-[48vh] w-[78vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(196, 220, 244, 0.16) 0%, rgba(132, 174, 216, 0.06) 48%, transparent 72%)',
        motionClass: 'ambient-orb-mist',
      },
      {
        className: 'top-[-20%] right-[-10%] h-[60vh] w-[62vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(114, 134, 186, 0.15) 0%, transparent 68%)',
        motionClass: 'ambient-orb-drift-reverse',
      },
    ],
  },
  vinyl: {
    baseColor: '#100a0f',
    wash: 'linear-gradient(180deg, #0e090d 0%, #170f16 54%, #1f141b 100%)',
    orbs: [
      {
        className: 'right-[-8%] bottom-[-18%] h-[76vh] w-[72vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(232, 188, 140, 0.24) 0%, rgba(194, 134, 148, 0.11) 46%, transparent 72%)',
        motionClass: 'ambient-orb-drift-slow',
      },
      {
        className: 'top-[-18%] left-[-10%] h-[68vh] w-[68vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(176, 118, 152, 0.2) 0%, rgba(128, 86, 126, 0.08) 46%, transparent 72%)',
        motionClass: 'ambient-orb-drift-reverse',
      },
      {
        className: 'top-[24%] left-[26%] h-[54vh] w-[54vw]',
        gradient:
          'radial-gradient(ellipse at center, rgba(244, 208, 172, 0.09) 0%, transparent 68%)',
        motionClass: 'ambient-orb-hearth',
      },
    ],
    showVinylRings: true,
  },
};

const SCENE_ORDER: AmbientSceneId[] = ['campfire', 'forest', 'ocean', 'vinyl'];

export const AmbientBackdrop: React.FC<AmbientBackdropProps> = ({ activeScene, isPlaying }) => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#0a090d] [contain:strict]"
    >
      {SCENE_ORDER.map((sceneId) => {
        const isActive = activeScene === sceneId;
        const atmosphere = SCENE_ATMOSPHERES[sceneId];

        return (
          <div
            key={sceneId}
            className={`absolute inset-0 transition-opacity duration-[1500ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isActive ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              backgroundColor: atmosphere.baseColor,
              backgroundImage: atmosphere.wash,
            }}
          >
            {atmosphere.orbs.map((orb, idx) => (
              <div
                key={idx}
                className={`ambient-orb absolute ${orb.className} ${orb.motionClass}`}
                data-playing={isActive && isPlaying ? 'true' : 'false'}
                style={{ backgroundImage: orb.gradient }}
              />
            ))}

            {/* 黑胶专属极简抽象同心柔光弧（克制几何意象，纯合成层极缓旋转） */}
            {atmosphere.showVinylRings && (
              <div
                className="ambient-vinyl-aura absolute right-[-18vmin] bottom-[-22vmin] h-[86vmin] w-[86vmin] rounded-full"
                data-playing={isActive && isPlaying ? 'true' : 'false'}
              >
                <div className="absolute inset-0 rounded-full border border-amber-100/[0.06]" />
                <div className="absolute inset-[11%] rounded-full border border-amber-100/[0.05]" />
                <div className="absolute inset-[22%] rounded-full border border-rose-100/[0.05]" />
                <div className="absolute inset-[34%] rounded-full border border-amber-100/[0.045]" />
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    backgroundImage:
                      'conic-gradient(from 0deg, rgba(246, 214, 176, 0.08) 0deg, transparent 58deg, transparent 180deg, rgba(236, 186, 206, 0.06) 210deg, transparent 268deg, rgba(246, 214, 176, 0.08) 360deg)',
                  }}
                />
              </div>
            )}
          </div>
        );
      })}

      {/* 极轻哑光艺术纸/胶片微颗粒纹理，消除暗部色带并赋予刊物级温润质感 */}
      <div className="ambient-grain-layer absolute inset-0" />

      {/* 柔和径向暗角，托起前景刊物排版与玻璃卡片的静谧层次 */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(120% 96% at 50% 42%, transparent 42%, rgba(4, 3, 8, 0.42) 100%)',
        }}
      />
    </div>
  );
};
