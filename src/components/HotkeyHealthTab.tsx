import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PROBE_PRESETS, normalizeHotkey } from '../lib/hotkeys';
import {
  ownerWatchAutoStart, ownerWatchCancel, ownerWatchStart, ownerWatchStatus, probeHotkeys, setPanelHotkey,
  type HotkeyProbe, type OwnerWatchStatus,
} from '../lib/tauriApi';

const STATUS_LABEL: Record<HotkeyProbe['status'], string> = {
  free: '未被占用',
  occupied: '被其他程序占用',
  system: 'Windows 系统占用',
  self: '须弥内部占用',
  invalid: '不可用',
};

type WatchPhase = 'idle' | 'watching' | 'found' | 'timeout' | 'error';

const OWNER_CACHE_KEY = 'sumeru.hotkey.owners.v3';
interface CachedOwner { pid: number; process: string; name: string; path?: string; title?: string; at: number }
function loadOwnerCache(): Record<string, CachedOwner> {
  try { const raw = JSON.parse(localStorage.getItem(OWNER_CACHE_KEY) ?? '{}') as Record<string, CachedOwner>; return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}
function saveOwnerCache(key: string, hit: NonNullable<OwnerWatchStatus['hit']>) {
  const cache = loadOwnerCache();
  cache[key.toUpperCase()] = { pid: hit.pid, process: hit.process, name: hit.name, path: hit.path, title: hit.title, at: Date.now() };
  try { localStorage.setItem(OWNER_CACHE_KEY, JSON.stringify(cache)); } catch { /* quota ignore */ }
}
function withCachedOwner(p: HotkeyProbe): HotkeyProbe {
  if (p.status !== 'occupied' || p.ownerName) return p;
  if (!isSafeAutoKey(p.key)) return p;
  const c = loadOwnerCache()[p.key.toUpperCase()];
  if (!c) return p;
  return { ...p, ownerApp: c.pid, ownerName: c.name, ownerProcess: c.process, ownerPath: c.path };
}

function hasAutoModifier(key: string): boolean {
  return key.includes('+') && /^(Ctrl|Alt|Shift|Win)\+/i.test(key);
}

function isSafeAutoKey(key: string): boolean {
  const k = key.trim();
  if (!(hasAutoModifier(k) || /^F([1-9]|1[0-9]|2[0-4])$/i.test(k))) return false;
  const lower = k.toLowerCase();
  if (/(^|\+)win\+/.test(lower)) return false;
  if (lower === 'alt+f4' || lower === 'alt+tab' || lower === 'ctrl+shift+esc' || lower === 'ctrl+alt+del' || lower === 'printscreen' || lower === 'pause') return false;
  return true;
}

export function HotkeyHealthTab({ panelKey, onPanelKeyChange }: {
  panelKey: string;
  onPanelKeyChange: (key: string) => void;
}) {
  const [probes, setProbes] = useState<HotkeyProbe[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [recording, setRecording] = useState(false);
  const [draftKeys, setDraftKeys] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState('');
  const [watchKey, setWatchKey] = useState<string | null>(null);
  const [autoMode, setAutoMode] = useState(false);
  const [watch, setWatch] = useState<OwnerWatchStatus | null>(null);
  const [watchPhase, setWatchPhase] = useState<WatchPhase>('idle');
  const [watchErr, setWatchErr] = useState('');
  const [batch, setBatch] = useState<{ current: string | null; remaining: number; found: number; failed: number } | null>(null);
  const [showAutoInfo, setShowAutoInfo] = useState(false);
  const watchTimer = useRef<number | null>(null);
  const batchCancel = useRef(false);
  // 递增令牌让旧观察和旧计时器的异步结果失效。
  const watchSeq = useRef(0);

  const runProbe = useCallback(async (list: string[], note = '') => {
    setLoading(true); setMsg('');
    try {
      const res = await probeHotkeys(list);
      setProbes(res.map(withCachedOwner));
      if (note) setMsg(note);
    } catch (e) {
      setMsg('体检失败：' + (e instanceof Error ? e.message : String(e)));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void runProbe(PROBE_PRESETS); }, [runProbe]);

  const stopWatchLoop = () => {
    if (watchTimer.current !== null) { window.clearInterval(watchTimer.current); watchTimer.current = null; }
  };
  useEffect(() => () => { stopWatchLoop(); batchCancel.current = true; void ownerWatchCancel(); }, []);

  const applyHit = (key: string, hit: NonNullable<OwnerWatchStatus['hit']>) => {
    saveOwnerCache(key, hit);
    setProbes((prev) => prev.map((p) => p.key.toLowerCase() === key.toLowerCase()
      ? { ...p, ownerApp: hit.pid, ownerName: hit.name, ownerProcess: hit.process, ownerPath: hit.path }
      : p));
  };

  // 单条定位：模拟按键；裸字母/数字键回退为手动。
  const beginLocate = useCallback(async (key: string) => {
    const mySeq = ++watchSeq.current;
    batchCancel.current = true; setBatch(null);
    setWatchKey(key); setWatch(null); setWatchErr(''); setWatchPhase('watching'); setMsg('');
    const parsedKey = key.trim();
    const canAuto = isSafeAutoKey(parsedKey);
    setAutoMode(canAuto);
    try {
      if (canAuto) await ownerWatchAutoStart(parsedKey, 4);
      else await ownerWatchStart(11);
    } catch (e) {
      if (mySeq !== watchSeq.current) return;
      setWatchPhase('error'); setWatchErr(e instanceof Error ? e.message : String(e)); setWatchKey(null); return;
    }
    if (mySeq !== watchSeq.current) return;
    stopWatchLoop();
    const startedAt = Date.now();
    const safetyMs = canAuto ? 9000 : 16000;
    watchTimer.current = window.setInterval(async () => {
      if (mySeq !== watchSeq.current) { stopWatchLoop(); return; }
      try {
        const s = await ownerWatchStatus();
        if (mySeq !== watchSeq.current) return;
        setWatch(s);
        if (s.state === 'found' || s.state === 'timeout') {
          stopWatchLoop(); setWatchPhase(s.state);
          if (s.state === 'found' && s.hit) applyHit(key, s.hit);
        } else if (s.state === 'idle') {
          // 后端刚启动时可能还没切到 watching，给 700ms 宽限期。
          if (Date.now() - startedAt > 700) { stopWatchLoop(); setWatchPhase('error'); setWatchErr('未获取到检测结果，请重试'); }
        } else if (Date.now() - startedAt > safetyMs) {
          // 后端观察线程异常时兜底结束等待。
          stopWatchLoop(); setWatchPhase('error'); setWatchErr('检测超时：没有收到扫描结果，请重试');
        }
      } catch (e) {
        if (mySeq !== watchSeq.current) return;
        stopWatchLoop(); setWatchPhase('error'); setWatchErr(e instanceof Error ? e.message : String(e));
      }
    }, 180);
  }, [applyHit]);

  const cancelLocate = useCallback(async () => {
    watchSeq.current += 1;
    stopWatchLoop();
    try { await ownerWatchCancel(); } catch { /* ignore */ }
    setWatchKey(null); setWatch(null); setWatchPhase('idle'); setWatchErr('');
  }, []);

  /** 等待观察结束并返回最终状态。 */
  const waitOwnerResult = async (maxMs = 5200): Promise<OwnerWatchStatus> => {
    const started = Date.now();
    for (;;) {
      await new Promise((res) => window.setTimeout(res, 160));
      const s = await ownerWatchStatus();
      if (s.state === 'found' || s.state === 'timeout' || s.state === 'idle') return s;
      if (Date.now() - started > maxMs) return s;
    }
  };

  /** 批量自动定位：依次模拟可安全检测的被占用组合并记录响应应用。 */
  const autoLocateAll = useCallback(async (list: HotkeyProbe[]) => {
    const targets = list.filter((p) => p.status === 'occupied' && isSafeAutoKey(p.key) && p.key.toUpperCase() !== (panelKey || '').toUpperCase());
    if (!targets.length) { setMsg('没有可自动检测的占用项'); return; }
    batchCancel.current = false; const batchSeq = ++watchSeq.current; stopWatchLoop();
    setMsg(''); setWatchKey(null); setWatch(null); setWatchPhase('idle');
    let found = 0; let failed = 0;
    for (let i = 0; i < targets.length; i++) {
      if (batchCancel.current) break;
      const key = targets[i].key;
      setBatch({ current: key, remaining: targets.length - i, found, failed });
      try {
        await ownerWatchAutoStart(key, 4);
        if (batchCancel.current || batchSeq !== watchSeq.current) break;
        const res = await waitOwnerResult();
        if (res.state === 'found' && res.hit) { applyHit(key, res.hit); found += 1; }
        else { failed += 1; }
      } catch { failed += 1; }
      await ownerWatchCancel().catch(() => {});
      // 留一点时间让被触发的窗口恢复，再测下一个。
      await new Promise((res) => window.setTimeout(res, 220));
    }
    setBatch(null);
    batchCancel.current = false;
    if (batchSeq !== watchSeq.current) return;
    setMsg('自动检测完成：识别 ' + found + ' 个应用' + (failed ? '，' + failed + ' 个未识别（可能是后台静默响应或键盘钩子）' : ''));
  }, [panelKey]);

  useEffect(() => {
    if (!recording) return;
    const down = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      const arr: string[] = [];
      if (e.ctrlKey) arr.push('Control'); if (e.altKey) arr.push('Alt'); if (e.shiftKey) arr.push('Shift'); if (e.metaKey) arr.push('Meta');
      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) arr.push(e.key);
      const next = normalizeHotkey(arr);
      setDraftKeys(next ? arr : []);
      if (next && !['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) setRecording(false);
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, [recording]);

  const draft = normalizeHotkey(draftKeys);

  const apply = async (key: string) => {
    setBusyKey(key); setMsg('');
    try {
      const active = await setPanelHotkey(key);
      onPanelKeyChange(active);
      setMsg(`已切换面板唤起键为 ${active}`);
      await runProbe(PROBE_PRESETS);
    } catch (e) {
      setMsg('设置失败：' + (e instanceof Error ? e.message : String(e)));
    } finally { setBusyKey(''); }
  };

  const testDraft = async () => {
    if (!draft) return;
    setLoading(true);
    try {
      const res = await probeHotkeys([draft]);
      setProbes((prev) => [...res.map(withCachedOwner), ...prev.filter((p) => p.key.toLowerCase() !== res[0].key.toLowerCase())]);
    } catch (e) { setMsg('检测失败：' + (e instanceof Error ? e.message : String(e))); }
    finally { setLoading(false); }
  };

  const draftProbe = probes.find((p) => p.key.toLowerCase() === draft.toLowerCase());
  const draftBusy = draftProbe ? draftProbe.status !== 'free' && draftProbe.status !== 'self' : false;
  // 排序：其他程序占用在前，Windows 系统占用在后。
  const ORDER: Record<HotkeyProbe['status'], number> = { free: 9, occupied: 0, invalid: 1, system: 2, self: 9 };
  const conflicts: HotkeyProbe[] = probes
    .filter((p) => p.status === 'occupied' || p.status === 'system' || p.status === 'invalid')
    .slice()
    .sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const selfProbes = probes.filter((p) => p.status === 'self');
  const freeCount = probes.filter((p) => p.status === 'free').length;
  const autoTargets = conflicts.filter((p) => p.status === 'occupied' && isSafeAutoKey(p.key) && p.key.toUpperCase() !== (panelKey || '').toUpperCase());
  const identified = conflicts.filter((p) => p.ownerName).length;

  return (
    <div className="tab-body">
      <div className="hk-head">
        <div>
          <div className="hk-title">当前面板唤起键：<b>{panelKey || '未注册'}</b></div>
          <div className="hk-desc">检测原理：模拟按键 + 观察响应应用。自动识别会模拟按下被占用的组合键，点上方按钮可查看完整说明。</div>
        </div>
        <div className="hk-head-actions">
          <button className="op-btn primary" disabled={loading || !!batch || !autoTargets.length} onClick={() => setShowAutoInfo(true)}>{batch ? '识别中… ' + batch.remaining : '自动识别全部占用应用'}</button>
          <button className="op-btn" disabled={loading || !!batch} onClick={() => void runProbe(PROBE_PRESETS, '已重新检测，占用状态已更新')}>{loading ? '检测中…' : '重新检测'}</button>
        </div>
      </div>

      <div className="hk-custom">
        <div className="hk-custom-title">自定义唤起键（支持 F8 等单键，也支持 Ctrl / Alt / Shift 组合）</div>
        <div className="hk-custom-row">
          <div className={'hk-record' + (recording ? ' recording' : '')} onClick={() => { setDraftKeys([]); setRecording(true); }}>
            {recording ? '请按下快捷键…' : (draft || '点击后按下快捷键')}
          </div>
          <button className="op-btn" disabled={!draft || loading} onClick={() => void testDraft()}>检测</button>
          <button className="op-btn primary" disabled={!draft || !!busyKey || draftBusy} onClick={() => void apply(draft)}>设为唤起键</button>
        </div>
        {draft && draftProbe && (
          <div className={'hk-draft ' + draftProbe.status}>
            检测结果：{STATUS_LABEL[draftProbe.status]}
            {draftProbe.status === 'occupied' && !draftProbe.ownerName ? '（可点下方同组合的「自动定位」）' : ''}
            {draftProbe.ownerName ? `：${draftProbe.ownerName}（${draftProbe.ownerProcess}，PID ${draftProbe.ownerApp}）` : ''}
            {draftProbe.status === 'system' && draftProbe.note ? `：${draftProbe.note}` : ''}
            {draftProbe.status === 'invalid' && draftProbe.note ? `：${draftProbe.note}` : ''}
          </div>
        )}
      </div>

      {msg && <div className="hk-msg">{msg}</div>}
      {batch && (
        <div className="hk-watch watching hk-batch">
          <div className="hk-watch-main">
            <span className="hk-watch-title">正在自动识别占用应用… 当前检测 <b>{batch.current}</b></span>
            <span className="hk-note">剩余 {batch.remaining} 个 · 已识别 {batch.found} 个{batch.failed ? ' · 未识别 ' + batch.failed + ' 个' : ''}（无需按键，请稍候）</span>
          </div>
          <button className="op-btn" onClick={() => { batchCancel.current = true; void ownerWatchCancel(); setBatch(null); setMsg('已停止自动识别'); }}>停止</button>
        </div>
      )}

      {watchKey && (
        <div className={'hk-watch ' + watchPhase}>
          <div className="hk-watch-main">
            {watchPhase === 'watching' ? (
              <>
                <span className="hk-watch-title">{autoMode ? <>正在自动检测 <b>{watchKey}</b>…</> : <>正在等待按下 <b>{watchKey}</b>…</>}</span>
                <span className="hk-note">{autoMode ? '须弥正在模拟按下该组合键并观察响应，稍候即可' : '按下后请观察约 1 秒'}{watch && watch.remainingMs > 0 ? '（剩余 ' + Math.max(1, Math.ceil(watch.remainingMs / 1000)) + 's）' : '…'}</span>
              </>
            ) : watchPhase === 'found' && watch?.hit ? (
              <>
                <span className="hk-watch-title">占用应用：<b>{watch.hit.name}</b></span>
                <div className="hk-watch-detail">
                  <div><span className="hk-note">进程</span> {watch.hit.process} <span className="hk-note">PID {watch.hit.pid}</span></div>
                  {watch.hit.path ? <div className="hk-path">{watch.hit.path}</div> : null}
                  {watch.hit.title ? <div><span className="hk-note">窗口</span> {watch.hit.title}</div> : null}
                </div>
              </>
            ) : watchPhase === 'timeout' ? (
              <span className="hk-watch-title">未识别到占用应用 <span className="hk-note">该键仍被其他程序占用，只是没有检测到可见响应</span></span>
            ) : watchPhase === 'error' ? (
              <span className="hk-watch-title">定位失败：{watchErr}</span>
            ) : null}
          </div>
          <button className="op-btn" onClick={() => void cancelLocate()}>{watchPhase === 'watching' ? '取消' : '关闭'}</button>
        </div>
      )}
      {watchPhase === 'timeout' && watch?.message && <div className="hk-msg hk-timeout">{watch.message}</div>}

      <div className="hk-section-title">被占用的快捷键（{conflicts.length}）{identified ? <span className="hk-chip ok">已识别 {identified} 个应用</span> : null}</div>
      <div className="hk-table">
        {conflicts.length === 0 && !loading && <div className="empty" style={{ padding: 18 }}>暂无被占用的快捷键</div>}
        {conflicts.map((p) => {
          const watchingThis = watchKey?.toLowerCase() === p.key.toLowerCase() && watchPhase === 'watching';
          const batchThis = batch?.current?.toLowerCase() === p.key.toLowerCase();
          return (
            <div key={p.key} className={'hk-row ' + p.status + (p.ownerName ? ' identified' : '')}>
              <div className="hk-key">{p.key}</div>
              <div className="hk-info">
                <span className={'hk-badge ' + p.status}>{STATUS_LABEL[p.status]}</span>
                {p.status === 'system' && p.note ? <span className="hk-owner">{p.note}</span> : null}
                {p.status === 'occupied' && p.ownerApp ? (
                  <div className="hk-app">
                    <div className="hk-app-title">占用应用：<b>{p.ownerName ?? p.ownerProcess}</b> <span className="hk-note">({p.ownerProcess}, PID {p.ownerApp})</span></div>
                    {p.ownerPath ? <div className="hk-path">{p.ownerPath}</div> : null}
                  </div>
                ) : p.status === 'occupied' ? (
                  <span className="hk-note">{batchThis ? '正在自动检测…' : '尚未识别，可点右侧定位或上方「自动识别全部」'}</span>
                ) : null}
                {p.status === 'invalid' && p.note ? <span className="hk-note">{p.note}</span> : null}
                {p.advisory ? <div className="hk-advisory">⚠ {p.advisory}</div> : null}
              </div>
              <div className="hk-act">
                {p.status === 'occupied' && !p.ownerName && (
                  watchingThis || batchThis
                    ? <span className="hk-waiting">{batchThis ? '识别中…' : '等待按键…'}</span>
                    : <button className="op-btn" disabled={!!batch} title={isSafeAutoKey(p.key) ? '自动模拟按下该热键并识别响应的应用（结束后自动恢复窗口）' : '该组合不适合自动模拟，将等待你手动按一次'} onClick={() => void beginLocate(p.key)}>{isSafeAutoKey(p.key) ? '自动定位' : '手动定位'}</button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="hk-section-title">须弥自用（{selfProbes.length}）</div>
      <div className="hk-table">
        {selfProbes.map((p) => (
          <div key={p.key} className="hk-row self">
            <div className="hk-key">{p.key}</div>
            <div className="hk-info">
              <span className={'hk-badge ' + p.status}>{panelKey && p.key.toLowerCase() === panelKey.toLowerCase() ? '当前唤起键' : '须弥内部占用'}</span>
              {p.owner ? <span className="hk-owner">{p.owner}</span> : null}
              {p.advisory ? <div className="hk-advisory">⚠ {p.advisory}</div> : null}
            </div>
          </div>
        ))}
      </div>
      <div className="hk-foot">其余 {freeCount} 个预设组合未被占用，已隐藏。</div>
      {showAutoInfo && createPortal((
        <div className="dialog-backdrop" onClick={() => setShowAutoInfo(false)}>
          <div className="dialog hk-auto-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>自动识别占用应用</h3>
            <p className="hk-auto-desc">Windows 不公开热键的注册者，须弥用「模拟按键 + 观察响应应用」来识别：依次按下每个可安全模拟的占用组合，观察哪个应用弹出窗口或抢占焦点，无需你按任何键。</p>
            <p className="hk-auto-desc">识别完成后会自动收起/关闭被触发的窗口并把界面交还须弥。Win 组合、截图、窗口管理等有强烈副作用的按键不会自动模拟；后台静默响应、键盘钩子或需管理员权限的程序可能识别不到。</p>
            <p className="hk-auto-desc">本次将自动识别 <b>{autoTargets.length}</b> 个占用组合。</p>
            <div className="dialog-actions">
              <button className="op-btn" onClick={() => setShowAutoInfo(false)}>取消</button>
              <button className="op-btn primary" onClick={() => { setShowAutoInfo(false); void autoLocateAll(probes); }}>开始识别</button>
            </div>
          </div>
        </div>
      ), document.body)}
    </div>
  );
}
