// 全局设计参数：所有数值按米/秒/秒计。
export const CONFIG = {
  title: '霓虹追风',
  subtitle: '新奥蕾莉亚 · 夜行投递',
  routeStart: 78,
  routeFinishOffset: 58,
  timeLimit: 100,
  maxSpeed: 31.5,
  roadHalfWidth: 4.5,
  rideHalfWidth: 3.92,
  coreCount: 9,
  checkpoints: [
    { distance: 315, index: '01', name: '金色花海', sub: 'SUNFLOWER FIELD' },
    { distance: 610, index: '02', name: '湿地倒影', sub: 'MIRROR WETLAND' },
    { distance: 875, index: '03', name: '落日高架', sub: 'SUNSET VIADUCT' }
  ],
  dragonAt: 330,
  audioEnabled: true
};

export const PALETTE = {
  cyan: 0x24f4ff,
  teal: 0x11c6c8,
  magenta: 0xff2f98,
  pink: 0xff72cf,
  purple: 0x7b4dff,
  amber: 0xffb23e,
  gold: 0xffd45c,
  orange: 0xff6926,
  red: 0xff3147,
  lime: 0xa8ff66,
  white: 0xf7f5ff,
  deep: 0x050611,
  navy: 0x0a1027
};

export const VIEW_MODES = [
  // offset 为赛道局部坐标：+X 是世界 +X（从跟车镜头看是画面左）。
  // follow/lead 让速度越高镜头越主动前馈，避免线性阻尼把跟车距离拉到 10 米。
  { id: 'chase', label: '追风', offset: [0, 2.15, -4.9], look: [0, 1.16, 7.1], fov: 60, follow: 8.5, lead: 0.10 },
  { id: 'low', label: '贴地', offset: [1.35, 1.03, -3.05], look: [0.12, 1.05, 8.0], fov: 64, follow: 10.0, lead: 0.085 },
  { id: 'wide', label: '航拍', offset: [-0.75, 4.05, -6.5], look: [0, 0.9, 11.4], fov: 54, follow: 6.0, lead: 0.105 }
];
