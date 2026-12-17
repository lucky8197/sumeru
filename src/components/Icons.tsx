// 自绘 SVG 线性图标，避免 Unicode 符号在不同机器上字体回退不一致。
const BASE = {
  width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
};

export function IconKeyboard() {
  return (<svg {...BASE}><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M6.5 14h11" /></svg>);
}
export function IconEdit() {
  return (<svg {...BASE}><path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20z" /><path d="M13.5 7l3 3" /></svg>);
}
export function IconPower() {
  return (<svg {...BASE}><path d="M12 3v8" /><path d="M6.3 6.8a8 8 0 1 0 11.4 0" /></svg>);
}
export function IconClose() {
  return (<svg {...BASE}><path d="M6 6l12 12M18 6L6 18" /></svg>);
}
export function IconRefresh() {
  return (<svg {...BASE}><path d="M20 11a8 8 0 0 0-14.7-4M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.7 4M20 20v-4h-4" /></svg>);
}
export function IconSearch({ size = 15 }: { size?: number }) {
  return (<svg {...BASE} width={size} height={size}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>);
}
export function IconPin({ filled }: { filled: boolean }) {
  return (<svg {...BASE} fill={filled ? 'currentColor' : 'none'}><path d="M12 17v5" /><path d="M8 3h8l-1.5 6 2.5 3.5V14H7v-1.5L9.5 9 8 3z" /></svg>);
}
export function IconFolder() {
  return (<svg {...BASE}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" /></svg>);
}
export function IconDownload() {
  return (<svg {...BASE}><path d="M12 3v11" /><path d="M7.5 10L12 14.5 16.5 10" /><path d="M4 19h16" /></svg>);
}
export function IconUpload() {
  return (<svg {...BASE}><path d="M12 15V4" /><path d="M7.5 8L12 3.5 16.5 8" /><path d="M4 19h16" /></svg>);
}
export function IconSun() {
  return (<svg {...BASE}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" /></svg>);
}
export function IconMoon() {
  return (<svg {...BASE}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></svg>);
}
export function IconCopy() {
  return (<svg {...BASE}><rect x="8.5" y="8.5" width="11" height="12" rx="2" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" /></svg>);
}
export function IconRichText() {
  return (<svg {...BASE}><path d="M5 6h14M5 12h14M5 18h9" /></svg>);
}
export function IconPaste() {
  return (<svg {...BASE}><path d="M4 7l14 5-6 2-2 6z" /></svg>);
}
export function IconStar({ filled }: { filled: boolean }) {
  return (<svg {...BASE} fill={filled ? 'currentColor' : 'none'}><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></svg>);
}
export function IconSpark() {
  return (<svg {...BASE}><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" /></svg>);
}
export function IconDownloadArrow() {
  return (<svg {...BASE}><path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M4 19h16" /></svg>);
}
export function IconText() {
  return (<svg {...BASE}><path d="M5 6h14M12 6v13M9 19h6" /></svg>);
}
