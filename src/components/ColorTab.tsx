import { useEffect, useState } from 'react';
import { writeClipboardText } from '../lib/tauriApi';

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export function ColorTab() {
  const [color, setColor] = useState('#6ce0ff');
  const [err, setErr] = useState('');
  const pick = async () => {
    const Eye = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
    if (!Eye) { setErr('当前环境不支持屏幕取色器'); return; }
    try { const r = await new Eye().open(); setColor(r.sRGBHex); setErr(''); void writeClipboardText(r.sRGBHex).catch(() => {}); }
    catch { setErr('已取消取色'); }
  };
  useEffect(() => { void 0; }, []);
  return (
    <div className="tab-body">
      <p style={{margin:0,color:'#88909e',fontSize:13}}>从屏幕上吸取任意颜色，结果自动复制。</p>
      <button className="primary wide" onClick={() => void pick()}>吸取颜色</button>
      <div style={{display:'flex',alignItems:'center',gap:12}}>
        <div style={{width:48,height:48,borderRadius:10,background:color,border:'1px solid rgba(255,255,255,0.2)'}} />
        <span style={{fontFamily:'monospace',fontSize:16}}>{color}</span>
      </div>
      {err && <div className="empty" style={{padding:8}}>{err}</div>}
    </div>
  );
}
