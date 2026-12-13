// ==UserScript==
// @name         华医网学习助手
// @namespace    local.huayi.learning
// @version      0.14.12
// @description  华医网课程进度、最高 5× 播放、自动进入首个待学课程、可选自动五星评价和稍后作答。不代答考核或修改学时。
// @match        https://xxzpx.91huayi.com/*
// @grant        none
// @run-at       document-start
// @noframes
// ==/UserScript==
(function (mount) {
    'use strict';
    if (document.getElementById('huayi-helper-v013')) return;
    // Some SDK builds have no BPlayer.instances and the page keeps its
    // instance local. Observe construction after the SDK script loads, before
    // the course creates a player. Preserve arguments, prototypes and options.
    const byContainer = new WeakMap();
    let observed;
    function observeSDK() {
        try {
            const Player = window.BPlayer;
            if (typeof Player !== 'function' || Player === observed || Player.instances ||
                typeof Player.prototype?.setSpeed !== 'function') return;
            const wrapper = new Proxy(Player, {
                construct(Target, args, newTarget) {
                    const player = Reflect.construct(Target, args, newTarget === wrapper ? Target : newTarget);
                    try {
                        const container = args[0]?.container;
                        if (container instanceof Element) byContainer.set(container, player);
                    } catch { /* Never interrupt the site's initialization. */ }
                    return player;
                }
            });
            window.BPlayer = wrapper;
            observed = wrapper;
        } catch { /* A read-only SDK can still expose an instance or a menu. */ }
    }
    document.addEventListener('load', e => {
        if (e.target instanceof HTMLScriptElement) observeSDK();
    }, true);
    observeSDK();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => mount(byContainer), {once:true});
    } else mount(byContainer);
})(function (byContainer) {
    'use strict';
    if (document.getElementById('huayi-helper-v013')) return;
    const panel = document.createElement('div');
    panel.id = 'huayi-helper-v013';
    panel.style.cssText = 'position:fixed;top:100px;right:20px;z-index:99999;background:white;color:#123;border:2px solid #008acb;border-radius:10px;padding:15px;width:270px;max-height:80vh;overflow:auto;box-shadow:0 4px 15px #0003;font:14px Arial,sans-serif;';
    function add(tag, text) {
        const e = document.createElement(tag);
        e.textContent = text || '';
        panel.appendChild(e);
        return e;
    }
    add('strong', '华医网学习助手 V0.14.12');
    const versionNote = add('small', '学习辅助测试版 · 0.14.12');
    versionNote.style.cssText = 'display:block;color:#52657a;margin:4px 0;';
    const status = add('p', '等待播放器');
    const progress = add('p');
    const bar = add('progress');
    bar.max = 100;
    bar.value = 0;
    bar.style.width = '100%';
    const remaining = add('p');
    const speedInfo = add('p', '倍速：等待检测');
    const speedLocate = add('button', '高亮播放器原生倍速');
    speedLocate.type = 'button';
    speedLocate.style.cssText = 'padding:7px;width:100%;cursor:pointer;margin-bottom:5px;';
    speedLocate.disabled = true;
    const count = add('p');
    const next = add('p');
    const note = add('p');
    const locate = add('button', '定位首个未学习课程');
    locate.type = 'button';
    locate.style.cssText = 'padding:8px;width:100%;cursor:pointer;';
    const go = add('button', '确认后进入首个待学课程');
    go.type = 'button';
    go.style.cssText = 'padding:8px;width:100%;margin-top:8px;cursor:pointer;background:#008acb;color:white;border:0;border-radius:5px;';
    go.disabled = true;
    const action = add('p');
    const nextLabel = add('label', ' 自动下一节');
    const autoNext = document.createElement('input');
    autoNext.type = 'checkbox';
    autoNext.checked = true;
    try { autoNext.checked = localStorage.getItem('huayi.autoNext') !== '0'; } catch {}
    nextLabel.prepend(autoNext);
    const firstLabel = add('label', ' 自动进入首个待学课程');
    firstLabel.style.display = 'block';
    const autoFirst = document.createElement('input');
    autoFirst.type = 'checkbox';
    autoFirst.checked = true;
    try { autoFirst.checked = localStorage.getItem('huayi.autoFirst') !== '0'; } catch {}
    autoFirst.disabled = !autoNext.checked;
    firstLabel.prepend(autoFirst);
    const queueInfo = add('p');
    queueInfo.style.cssText = 'margin:5px 0;line-height:1.5;color:#075e83;';
    const cancelNext = add('button', '取消本次切课');
    cancelNext.type = 'button';
    cancelNext.hidden = true;
    cancelNext.style.cssText = speedLocate.style.cssText;
    count.before(nextLabel, firstLabel, queueInfo, cancelNext);

    const ratingsBox = add('div');
    ratingsBox.style.cssText = 'display:none;border-top:1px solid #ccc;margin-top:8px;padding-top:8px;';
    const ratingNames = ['课程评价', '重点突出', '符合需求', '授课老师'];
    const ratingInputs = ratingNames.map(name => {
        const line = document.createElement('label');
        line.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin:5px 0;';
        line.appendChild(document.createTextNode(name));
        const input = document.createElement('select');
        for (let n = 0; n <= 5; n++) {
            const o = document.createElement('option');
            o.value = String(n);
            o.textContent = n ? n + ' 星' : '请选择';
            input.appendChild(o);
        }
        input.value = '5';
        line.appendChild(input);
        ratingsBox.appendChild(line);
        return input;
    });
    const allStars = document.createElement('button');
    allStars.type = 'button';
    allStars.textContent = '一键全选五星';
    allStars.style.cssText = 'width:100%;padding:8px;';
    allStars.addEventListener('click', event => {
        if (!event.isTrusted || document.hidden || ratingBusy || submitPending || promptText() !== '评价') return;
        ratingInputs.forEach(input => { input.value = '5'; });
        clearPrepared();
    });
    ratingsBox.appendChild(allStars);
    const fillRating = document.createElement('button');
    fillRating.type = 'button';
    fillRating.textContent = '应用评分并提交';
    fillRating.style.cssText = 'width:100%;padding:8px;margin-top:5px;cursor:pointer;';
    ratingsBox.appendChild(fillRating);
    const confirmRating = document.createElement('button');
    confirmRating.type = 'button';
    confirmRating.textContent = '核对原网页星级后提交';
    confirmRating.style.cssText = 'display:none;width:100%;padding:8px;margin-top:5px;cursor:pointer;background:#008acb;color:white;border:0;border-radius:5px;';
    ratingsBox.appendChild(confirmRating);
    const ratingMessage = document.createElement('p');
    ratingsBox.appendChild(ratingMessage);
    document.body.appendChild(panel);
    // Use a non-modal top-layer panel without altering the site's backdrop.
    // A native modal makes all outside nodes inert, including other popovers.
    panel.style.zIndex = '2147483647';
    panel.style.pointerEvents = 'auto';
    panel.style.margin = '0';
    panel.style.left = panel.style.bottom = 'auto';
    panel.style.height = 'fit-content';
    function positionPanel() {
        const modal = Array.from(document.querySelectorAll('dialog[open]'))
            .reverse().find(el => el.matches(':modal') && visible(el));
        const host = modal || document.body;
        if (panel.parentElement !== host) host.appendChild(panel);
        if (typeof panel.showPopover === 'function' && !panel.matches(':popover-open')) {
            panel.setAttribute('popover', 'manual');
            try { panel.showPopover(); }
            catch { panel.removeAttribute('popover'); }
        }
    }
    positionPanel();
    function seconds(s) {
        const a = s.split(':');
        if (a.length < 2 || a.length > 3) return NaN;
        if (a.some(n => !n || !Array.from(n).every(c => c >= '0' && c <= '9'))) return NaN;
        if (a.slice(1).some(n => Number(n) >= 60)) return NaN;
        return a.reduce((t, n) => t * 60 + Number(n), 0);
    }
    function format(n) {
        return Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
    }
    function readTimes(text) {
        const pairs = Array.from(text.matchAll(/(?:^|[^\d:])(\d{1,4}:\d{2}(?::\d{2})?)\s*\/\s*(\d{1,4}:\d{2}(?::\d{2})?)(?![\d:])/g));
        const valid = pairs.map(m => ({current:m[1],total:m[2],now:seconds(m[1]),end:seconds(m[2])}))
            .filter(t => Number.isFinite(t.now) && Number.isFinite(t.end) && t.end > 0 && t.now <= t.end);
        const unique = new Map(valid.map(t => [t.now + '/' + t.end,t]));
        return unique.size === 1 ? unique.values().next().value : null;
    }
    function pending() {
        return Array.from(document.querySelectorAll('.lessonList .listItem')).filter(row =>
            Array.from(row.querySelectorAll('.likeNumber button')).some(b => b.textContent.trim() === '未学习'));
    }
    function label(row) {
        const lines = row.innerText.split('\n').map(s => s.trim()).filter(Boolean);
        return lines.find(s => s !== '未学习') || '请查看右侧目录';
    }
    locate.addEventListener('click', () => {
        const row = pending()[0];
        if (!row) return;
        row.scrollIntoView({block:'nearest',behavior:'smooth'});
        const old = row.style.outline;
        row.style.outline = '3px solid #00aadd';
        setTimeout(() => { row.style.outline = old; }, 4000);
    });
    // Identify visible platform prompts.
    function visible(e) {
        if (!e.getClientRects().length) return false;
        for (let p = e; p; p = p.parentElement) {
            const css = getComputedStyle(p);
            if (css.display === 'none' || css.visibility === 'hidden' || Number(css.opacity) === 0 || p.hidden) return false;
        }
        return true;
    }

    function readPreference(key) {
        try { return localStorage.getItem('huayi.speed.' + key); }
        catch { return null; }
    }
    function savePreference(key, value) {
        try { localStorage.setItem('huayi.speed.' + key, value); }
        catch { /* Keep using the in-page selection when storage is blocked. */ }
    }
    const speeds = [1, 1.25, 1.5, 1.75, 2, 5];
    // Upgrade the old course default once. Later choices, including 2×,
    // remain explicit user preferences. Leave non-course videos alone.
    let courseRateInitialized = readPreference('courseFive') === '1';
    function initializePlaylistRate() {
        if (courseRateInitialized || !autoRate.checked ||
            (!document.querySelector('.lessonList .listItem') && !window.BPlayer &&
                !window.bplayer?.setSpeed && !window.player?.setSpeed)) return;
        courseRateInitialized = true;
        savePreference('courseFive', '1');
        if (preferred !== 2) return;
        preferred = 5;
        selectRate.value = '5';
        savePreference('rate', '5');
    }
    const savedRate = Number(readPreference('rate'));
    let preferred = speeds.includes(savedRate) ? savedRate : 2;
    const rateLabel = add('label', '偏好倍速 ');
    const selectRate = document.createElement('select');
    for (const rate of speeds) selectRate.add(new Option(rate.toFixed(2).replace(/0$/, '') + '×', String(rate)));
    selectRate.value = String(preferred);
    rateLabel.appendChild(selectRate);
    speedInfo.before(rateLabel);
    const toggleLabel = add('label', ' 自动倍速');
    const autoRate = document.createElement('input');
    autoRate.type = 'checkbox';
    autoRate.checked = readPreference('enabled') !== '0';
    toggleLabel.prepend(autoRate);
    rateLabel.before(toggleLabel, '　');
    selectRate.disabled = !autoRate.checked;
    autoRate.addEventListener('change', () => {
        savePreference('enabled', autoRate.checked ? '1' : '0');
        selectRate.disabled = lockRate.disabled = !autoRate.checked;
        const video = courseVideo();
        if (video) sessions.delete(video);
        syncRate(promptText(), true, true);
    });
    selectRate.addEventListener('change', () => {
        const rate = Number(selectRate.value);
        if (!speeds.includes(rate) || rate === preferred) return;
        courseRateInitialized = true;
        savePreference('courseFive', '1');
        preferred = rate;
        savePreference('rate', String(rate));
        syncRate(promptText(), true, true);
    });
    const lockLabel = add('label', ' 锁定倍速');
    lockLabel.style.display = 'block';
    const lockRate = document.createElement('input');
    lockRate.type = 'checkbox';
    lockRate.checked = readPreference('lock') !== '0';
    lockRate.disabled = !autoRate.checked;
    lockLabel.prepend(lockRate);
    speedInfo.before(lockLabel);
    lockRate.addEventListener('change', () => {
        savePreference('lock', lockRate.checked ? '1' : '0');
        const video = courseVideo();
        if (video) sessions.delete(video);
        syncRate(promptText(), true, true);
    });
    const rateStatus = add('p');
    const applyRate = add('button', '应用当前倍速');
    applyRate.type = 'button';
    applyRate.style.cssText = speedLocate.style.cssText;
    applyRate.addEventListener('click', event => {
        if (event.isTrusted) syncRate(promptText(), true, true);
    });
    speedInfo.before(rateStatus, applyRate);
    const measured = add('div');
    measured.style.cssText = 'font-weight:bold;margin:6px 0;line-height:1.5;';
    applyRate.before(measured);
    let sample, measuredRate = 0;
    function clearSample(message = '测速中…') {
        sample = null;
        measuredRate = 0;
        measured.textContent = message;
        measured.style.color = '#52657a';
    }
    for (const event of ['seeking', 'emptied', 'pause', 'playing']) {
        document.addEventListener(event, e => {
            if (e.target === sample?.video) clearSample(event === 'pause' ? '实测：已暂停' : undefined);
        }, true);
    }
    document.addEventListener('visibilitychange', () => clearSample());
    // One paused element cannot establish that the entire course is paused.
    // Sample once per panel update, independent of media events and seeks.
    let clockWatch;
    function checkClock(controls, time) {
        const now = performance.now();
        const prev = clockWatch;
        if (!prev || prev.controls !== controls || prev.end !== time.end ||
            time.now < prev.pos || now - prev.at > 3000 ||
            time.now - prev.pos > 1 + (now - prev.at) * 0.0055) {
            if (prev && (prev.controls !== controls || prev.end !== time.end || time.now < prev.pos)) {
                menuAttempt = clockRequest = null;
            }
            clockWatch = {controls, end:time.end, pos:time.now, at:now, steps:0, moved:now};
            clockSample = null;
            return;
        }
        if (time.now > prev.pos) {
            prev.steps++;
            prev.moved = now;
        } else if (now - prev.moved > 2200) {
            prev.steps = 0;
        }
        prev.at = now;
        prev.pos = time.now;
    }
    function measureSpeed(prompt) {
        const video = courseVideo();
        if ((!video || video.paused) && !document.hidden && !prompt) {
            const controls = document.querySelector('.bplayer-control-wrap');
            const time = controls && readTimes(controls.textContent);
            if (time) {
                checkClock(controls, time);
                return estimateClock(controls, time);
            }
        }
        clockSample = clockWatch = null;
        if (!video || document.hidden || video.readyState < 1) return clearSample('实测：等待视频');
        if (video.paused || video.ended) return clearSample('实测：已暂停');
        if (video.seeking) return clearSample();
        measuredRate = 0;
        const now = performance.now();
        const position = video.currentTime;
        const source = video.srcObject || video.currentSrc;
        const last = sample;
        sample = {video, now, position, source, preferred};
        if (!last || last.video !== video || last.source !== source || last.preferred !== preferred) {
            measured.textContent = '测速中…';
            measured.style.color = '#52657a';
            return;
        }
        const seconds = (now - last.now) / 1000;
        const progress = position - last.position;
        if (seconds < 0.5 || seconds > 3 || progress < 0) return clearSample();
        const speed = progress / seconds;
        measuredRate = speed;
        const slow = autoRate.checked && speed < preferred * 0.9;
        // A media property can reflect the request even when the player
        // clock continues at 1×. Try the linked public player only once.
        const state = sessions.get(video);
        if (slow && !prompt && lockRate.checked && state?.locked && !state.triedPlayer &&
            state.source === source && state.rate === preferred && video.readyState >= 3 &&
            speed > 0.5 && video.playbackRate === preferred) {
            try {
                const write = rateWriter(video, preferred, true);
                if (write) {
                    state.triedPlayer = true;
                    Promise.resolve(write()).then(result => {
                        if (result === false) state.refused = true;
                    }, () => { state.refused = true; });
                }
            } catch { state.triedPlayer = true; state.refused = true; }
        }
        measured.style.color = slow ? '#ad4200' : '#006649';
        measured.textContent = '实测 ' + speed.toFixed(1) + '× · ' + seconds.toFixed(1) +
            ' 秒播放 ' + progress.toFixed(1) + ' 秒' + (slow ? '（低于目标 ' + preferred + '×）' : '');
    }
    const sessions = new WeakMap();
    document.addEventListener('emptied', event => sessions.delete(event.target), true);
    // Wait for playback to advance before the first automatic write.
    // Normal mode applies once per source. Locked mode follows playback events.
    function started(video) {
        const ranges = video.played;
        for (let i = 0; i < ranges.length; i++) {
            if (ranges.end(i) - ranges.start(i) >= 0.3) return true;
        }
        return false;
    }
    document.addEventListener('timeupdate', event => {
        const video = event.target;
        if (video instanceof HTMLMediaElement && !sessions.has(video) &&
            autoRate.checked && !video.paused && started(video) && video === courseVideo()) {
            syncRate(promptText());
        }
    }, true);

    function chooseMedia(nodes, controls) {
        const ready = nodes.filter(m => m.readyState >= 1 && !m.error);
        const active = ready.filter(m => !m.paused && !m.ended);
        const pool = active.length ? active : ready;
        if (pool.length === 1) return pool[0];
        const clock = controls && readTimes(controls.textContent);
        if (clock) {
            const matched = pool.filter(m => Math.abs(m.currentTime - clock.now) < 3 &&
                Math.abs(m.duration - clock.end) < 3);
            if (matched.length === 1) return matched[0];
        }
        return null;
    }

    function collectMedia(root, info) {
        const nodes = Array.from(root.querySelectorAll('video,audio'));
        for (const el of root.querySelectorAll('*')) {
            if (el.shadowRoot) nodes.push(...collectMedia(el.shadowRoot, info));
            if (el.localName === 'canvas') info.canvases++;
            if (el.localName !== 'iframe') continue;
            const doc = el.contentDocument;
            if (doc) nodes.push(...collectMedia(doc, info));
            else info.inaccessible++;
        }
        return nodes;
    }

    let mediaHint = '', pausedOnly = false;
    function courseVideo(forStart = false) {
        pausedOnly = false;
        const controls = document.querySelector('.bplayer-control-wrap');
        const info = {inaccessible:0, canvases:0};
        let fallback = null, paused = null;
        let count = 0;
        if (controls) {
            try {
                const player = window.player;
                const media = player?.getMediaElement?.();
                const container = player?.getContainer?.() || player?.el?.();
                if (container?.contains(controls) && container !== document.body &&
                    container !== document.documentElement && media instanceof HTMLMediaElement) fallback = media;
            } catch { /* A public instance may still be initializing. */ }
        }
        // Prefer the closest player scope with a running track. A paused
        // placeholder inside the controls must not hide an active sibling.
        for (let root = controls?.parentElement || document.body; root; root = root.parentElement) {
            info.inaccessible = info.canvases = 0;
            const nodes = controls ? collectMedia(root, info) : Array.from(root.querySelectorAll('video')).filter(visible);
            if (fallback && !nodes.includes(fallback)) nodes.push(fallback);
            count = nodes.length;
            const selected = chooseMedia(nodes, controls);
            if (selected && !selected.paused && !selected.ended) return selected;
            if (nodes.some(m => m.readyState && !m.paused && !m.ended && !m.error)) {
                mediaHint = '多个媒体正在播放，无法确定课程';
                return null;
            }
            if (selected && !selected.ended) paused ||= selected;
            if (root === document.body) break;
        }
        if (paused && controls && forStart) {
            const time = readTimes(controls.textContent);
            return time && Math.abs(paused.currentTime - time.now) < 3 &&
                (!Number.isFinite(paused.duration) || Math.abs(paused.duration - time.end) < 3) ? paused : null;
        }
        if (paused && controls && readTimes(controls.textContent)) {
            pausedOnly = true;
            mediaHint = '仅找到暂停的媒体节点';
            return null;
        }
        if (paused) return paused;
        mediaHint = count ? '检测到 ' + count + ' 个媒体，未确定可用音视频' :
            info.inaccessible ? '内嵌页面不可访问，未找到媒体' :
            info.canvases ? '仅检测到画布，未找到音视频' : '未找到视频或音频元素';
        return null;
    }

    function explicitSpeedLimit(area) {
        const text = area.innerText.replace(panel.innerText, '').replace(/\s/g, '');
        return /(?:禁止|不允许|不支持|禁用|不可|无法|不能)(?:使用|开启|设置)?倍速|倍速(?:播放)?已?(?:禁用|关闭|受限)|仅(?:限|允许|支持)原速/.test(text);
    }
    function restricted(video) {
        const controls = document.querySelector('.bplayer-control-wrap');
        if (video.controlsList?.contains('noplaybackrate') ||
            video.closest('[data-allow-playback-rate="false"],[data-disable-playback-rate="true"]')) return true;
        let area = controls || video.parentElement;
        while (area && !area.contains(video)) area = area.parentElement;
        area ||= controls?.parentElement || video.parentElement;
        if (!area) return true;
        if (explicitSpeedLimit(area)) return true;
        const choices = new Set();
        let hasMenu = false;
        for (const el of area.querySelectorAll('button,a,span,li,div,[role=button],[role=option]')) {
            if (panel.contains(el)) continue;
            const label = el.getAttribute('aria-label') || el.title || el.textContent.trim();
            const match = label.match(/^(\d+(?:\.\d+)?)\s*(?:倍速?|x|×)$/i);
            if (!match && !/倍速|播放速度|playback rate/i.test(label)) continue;
            if (el.closest(':disabled,[aria-disabled=true],.disabled')) return true;
            if (match && el.matches('li,[role=option]')) hasMenu = true;
            if (match && !el.childElementCount) choices.add(Number(match[1]));
        }
        return (hasMenu || choices.size > 1) && !choices.has(preferred);
    }

    // Use only a published instance tied to this video. Never fall back
    // to a direct media write when a player rejects or limits a rate.
    function rateWriter(video, rate, playerOnly = false) {
        const root = video.closest('.video-js');
        const player = (root && window.videojs?.getPlayer?.(root)) || window.player;
        if (player && (player.getMediaElement?.() === video ||
            player.el?.().contains(video) || player.getContainer?.().contains(video))) {
            return publicWriter(player, rate);
        }
        return playerOnly ? null : () => { video.playbackRate = rate; };
    }

    function publicWriter(player, rate) {
        const rates = player.getAvailablePlaybackRates?.() ?? player.playbackRates?.();
        if (player.supportsPlaybackRate === false ||
            (typeof player.supportsPlaybackRate === 'function' && !player.supportsPlaybackRate()) ||
            (rates != null && (!Array.isArray(rates) || !rates.map(Number).includes(rate)))) return null;
        if (typeof player.setPlaybackRate === 'function') return () => player.setPlaybackRate(rate);
        if (typeof player.playbackRate === 'function') return () => player.playbackRate(rate);
        return null;
    }

    // Some slide players expose a clock and a public player but no media node.
    let clockSample, clockRequest;
    function estimateClock(controls, time) {
        const now = performance.now();
        const last = clockSample;
        if (!last || last.controls !== controls || last.end !== time.end ||
            last.rate !== preferred || time.now < last.pos || now - last.start > 5500) {
            clockSample = {controls, end:time.end, pos:time.now, start:now, rate:preferred};
            clearSample('正从控制栏估算速度…');
            return;
        }
        const seconds = (now - last.start) / 1000;
        const delta = time.now - last.pos;
        if (seconds < 2.8) return;
        if (delta > 5.5 * seconds + 1) {
            clockSample = null;
            return clearSample('进度跳转，重新估算…');
        }
        measuredRate = delta / seconds;
        measured.textContent = delta ? '进度估算 ' + (delta / seconds).toFixed(1) +
            '× · ' + seconds.toFixed(1) + ' 秒前进 ' + delta + ' 秒' : '控制栏进度未变化';
        last.start = now;
        last.pos = time.now;
    }
    // BPlayer's public API uses setSpeed, speed and a clock in seconds.
    // Prefer an exact container. A global without a container must also
    // match the one running course clock and be unambiguous.
    const playerClocks = new WeakMap();
    function findBPlayer(controls, time) {
        try { return matchBPlayer(controls, time); }
        catch { return null; }
    }
    function matchBPlayer(controls, time) {
        const candidates = new Set([window.bplayer, window.bPlayer, window.player]);
        try { if (typeof bplayer !== 'undefined') candidates.add(bplayer); } catch {}
        for (let el = controls; el && el !== document.body; el = el.parentElement) {
            const player = byContainer.get(el);
            if (player) candidates.add(player);
        }
        const registry = window.BPlayer?.instances;
        if (registry) Object.values(registry).forEach(player => candidates.add(player));
        const tied = [], timed = [];
        for (const player of candidates) {
            try {
                if (typeof player?.setSpeed !== 'function' || player.paused === true) continue;
                const container = player.container || player.options?.container || player.getContainer?.();
                if (container) {
                    if (container !== document.body && container !== document.documentElement &&
                        container.contains?.(controls)) tied.push(player);
                } else if (player.paused === false && Number.isFinite(player.speed)) {
                    const pos = player.currentTime;
                    const previous = playerClocks.get(player);
                    playerClocks.set(player, {controls, pos, now:time.now});
                    // Streamed WebM can report an infinite duration. Require
                    // two advancing, synchronised readings when no host is known.
                    if (Number.isFinite(player.duration) && Math.abs(player.duration - time.end) >= 2) continue;
                    if (previous?.controls === controls && time.now > previous.now && pos > previous.pos &&
                        Math.abs(pos - time.now) < 2 && Math.abs(previous.pos - previous.now) < 2) timed.push(player);
                }
            } catch { /* Ignore an instance being destroyed during a lesson change. */ }
        }
        if (tied.length) return tied.length === 1 ? tied[0] : null;
        return timed.length === 1 && document.querySelectorAll('.bplayer-control-wrap').length === 1 ? timed[0] : null;
    }
    function bPlayerRate(player, controls) {
        const area = player.container || player.options?.container || controls.parentElement;
        if (explicitSpeedLimit(area) || player.supportsPlaybackRate === false ||
            (typeof player.supportsPlaybackRate === 'function' && !player.supportsPlaybackRate()) ||
            area.closest('[data-allow-playback-rate=false],[data-disable-playback-rate=true]') ||
            area.querySelector('[controlslist~=noplaybackrate],.bplayer-speed-control:is(.disabled,[aria-disabled=true])')) return 0;
        const declared = player.getAvailablePlaybackRates?.();
        const list = declared ?? player.options?.rateList ?? player.rateList;
        if (list != null && !Array.isArray(list)) return 0;
        const rates = (list ?? speeds).map(Number);
        if (preferred === 5 && list && rates.includes(5)) return 5;
        if (preferred === 5 && !declared && rates.includes(2) &&
            Array.isArray(player.options?.rateList) && fiveTrack(player)) return 5;
        return Math.max(0,...rates.filter(n => n <= Math.min(preferred,2) && (n > 1 || n === preferred)));
    }
    // The SDK setter clamps to 2×. Use the linked media's standard rate
    // for the optional 5× setting, keeping the original menu list reversible.
    let fiveSession;
    function fiveTrack(player) {
        const track = player.video;
        if (!track || typeof track.playbackRate !== 'number' || track.ended || track.error ||
            track.controlsList?.contains('noplaybackrate')) return null;
        return track;
    }
    function releaseFive() {
        const session = fiveSession;
        if (!session) return;
        fiveSession = null;
        const {options, original, extended, tracks} = session;
        try { if (options.rateList === extended) options.rateList = original; } catch {}
        for (const {track, rate} of tracks) {
            try { if (track.playbackRate === 5) track.playbackRate = rate; } catch {}
        }
    }
    window.addEventListener('pagehide', releaseFive);
    function applyFive(player) {
        const track = fiveTrack(player);
        if (!track) return false;
        if (!fiveSession || fiveSession.player !== player || fiveSession.track !== track ||
            fiveSession.options !== player.options || player.options.rateList !== fiveSession.extended) {
            releaseFive();
            const options = player.options;
            const original = options.rateList;
            const extended = original.includes(5) ? original : [...original,5];
            const tracks = [track];
            if (options.showAudioMode && player.audio && player.audio !== track &&
                typeof player.audio.playbackRate === 'number') tracks.push(player.audio);
            fiveSession = {player, track, options, original, extended,
                tracks:tracks.map(track => ({track, rate:track.playbackRate}))};
            if (extended !== original) options.rateList = extended;
        }
        for (const item of fiveSession.tracks) item.track.playbackRate = 5;
        return fiveSession.tracks.every(item => item.track.playbackRate === 5);
    }
    function sendClockRate(request, write) {
        request.pending = true;
        if (request.bjy) {
            clockSample = null;
            clearSample('正在核实百家云播放进度…');
        }
        try {
            Promise.resolve(write()).then(result => {
                request.failed = result === false;
            }, () => { request.failed = true; }).finally(() => { request.pending = false; });
        } catch {
            request.failed = true;
            request.pending = false;
        }
    }
    let bPlayerDetected = false;
    function syncClockPlayer(manual, nativePlayer = null) {
        const controls = document.querySelector('.bplayer-control-wrap');
        const time = controls && readTimes(controls.textContent);
        if (!time) return;
        if (!autoRate.checked) {
            menuAttempt = clockRequest = null;
            rateStatus.textContent = '自动倍速已关闭';
            return;
        }
        const bjy = nativePlayer || findBPlayer(controls, time);
        bPlayerDetected = Boolean(bjy);
        if (pausedOnly && !manual) {
            if (clockWatch?.controls !== controls || clockWatch.steps < 2) {
                rateStatus.textContent = '仅找到暂停节点，正在核对课程进度';
                return;
            }
            rateStatus.textContent = '课程进度在推进，未找到可调速的播放源';
        }
        try {
            const player = bjy || window.player;
            let rate = preferred, write;
            if (bjy) {
                if (!manual && !nativePlayer && (clockWatch?.controls !== controls || clockWatch.steps < 2)) return;
                rate = bPlayerRate(bjy, controls);
                if (!rate) {
                    releaseFive();
                    rateStatus.textContent = '百家云未提供可用倍速档位';
                    return;
                }
                if (rate === 5 && !manual && time.now === 0) {
                    rateStatus.textContent = '百家云 5× 等待播放进度';
                    return;
                }
                if (fiveSession && (rate !== 5 || fiveSession.player !== bjy)) releaseFive();
                write = () => {
                    if (rate !== 5 || !fiveTrack(bjy) || !Array.isArray(bjy.options?.rateList)) return bjy.setSpeed(rate);
                    try { if (applyFive(bjy)) return true; } catch { /* Read-only list or media. */ }
                    releaseFive();
                    clockRequest.fallback = true;
                    return bjy.setSpeed(2);
                };
            } else {
                const container = player?.getContainer?.() || player?.el?.();
                if (!container?.contains(controls) || container === document.body ||
                    container === document.documentElement) return useSpeedMenu(controls, time, manual);
                write = publicWriter(player, rate);
                if (!write) return useSpeedMenu(controls, time, manual);
            }
            applyRate.disabled = false;
            if (manual || !clockRequest || clockRequest.player !== player ||
                clockRequest.controls !== controls || clockRequest.end !== time.end ||
                clockRequest.rate !== rate || time.now < clockRequest.pos ||
                (rate === 5 && bjy && clockRequest.track !== bjy.video)) {
                clockRequest = {player, controls, rate, track:bjy?.video, bjy:Boolean(bjy), end:time.end, pos:time.now};
                sendClockRate(clockRequest, write);
            }
            const request = clockRequest;
            request.pos = time.now;
            if (request.failed) {
                rateStatus.textContent = '播放器未接受调速';
                return;
            }
            if (!bjy) {
                rateStatus.textContent = '已请求播放器使用 ' + rate + '×，请核对进度估算';
                return;
            }
            // A reported speed can be stale after initialization. Only a fresh
            // advancing time sample can trigger one retry in locked mode.
            if (request.fallback) rate = 2;
            const slow = measuredRate > 0 && measuredRate < rate * 0.83;
            if (slow && lockRate.checked && !request.retried && !request.pending &&
                (nativePlayer || (clockWatch && clockWatch.moved === clockWatch.at)) && time.now < time.end) {
                request.retried = true;
                sendClockRate(request, write);
            }
            if (!slow) request.slowSamples = 0;
            if (rate === 5 && slow && request.retried && !request.pending && fiveSession &&
                request.lastSample !== (nativePlayer ? sample?.now : clockSample?.start)) {
                request.lastSample = nativePlayer ? sample?.now : clockSample?.start;
                request.slowSamples = (request.slowSamples || 0) + 1;
            }
            if (rate === 5 && request.slowSamples >= 2 && fiveSession) {
                releaseFive();
                request.fallback = true;
                rate = 2;
                sendClockRate(request, () => bjy.setSpeed(2));
            }
            const label = '百家云 ' + rate + '×' + (preferred === 5 && rate < 5 ? '（5× 不可用）' : '');
            rateStatus.textContent = !measuredRate ? label + (request.retried ? ' 已重试，等待测速' : ' 已请求，等待测速') :
                slow ? label + ' 未生效，进度约 ' + measuredRate.toFixed(1) + '×' :
                label + (nativePlayer ? '，以实测为准' : '，以进度估算为准');
        } catch { rateStatus.textContent = '播放器接口暂不可用'; }
    }

    function showRate(video, message = '') {
        const actual = video.playbackRate;
        rateStatus.textContent = (Number.isFinite(actual) ? '接口读数 ' + actual + '×' : '接口读数未知') + message;
    }
    document.addEventListener('ratechange', event => {
        if (event.target === courseVideo()) syncRate(promptText(), false);
    }, true);

    // Keep at most one pending correction. Recheck the selected video,
    // settings and prompts when it fires, including after source changes.
    let correction;
    function syncLocked(video, manual) {
        const source = video.srcObject || video.currentSrc;
        let state = sessions.get(video);
        if (!state?.locked || state.source !== source || state.rate !== preferred) {
            state = {locked:true, source, rate:preferred, next:0};
            sessions.set(video, state);
        }
        if (video.playbackRate !== preferred && (manual || (!video.paused && !video.ended))) {
            const delay = state.next - performance.now();
            if (!manual && delay > 0) {
                if (!correction) correction = setTimeout(() => {
                    correction = null;
                    if (lockRate.checked && autoRate.checked && video === courseVideo() &&
                        sessions.get(video) === state) syncRate(promptText());
                }, delay + 1);
            } else {
                // Bound event feedback when the player also changes the rate.
                state.next = performance.now() + 150;
                try {
                    video.playbackRate = preferred;
                    if (video.playbackRate !== preferred) state.next = performance.now() + 1000;
                } catch {
                    state.next = performance.now() + 1000;
                }
            }
        }
        applyRate.disabled = video.playbackRate === preferred;
        showRate(video, state.refused ? '（播放器未接受调整）' : applyRate.disabled ? '（已设置，见下方实测）' :
            video.paused ? '（开播后锁定）' : '（目标 ' + preferred + '×，尚未生效）');
    }
    document.addEventListener('playing', event => {
        if (lockRate.checked && event.target === courseVideo()) syncRate(promptText());
    }, true);

    function syncRate(prompt, apply = true, manual = false) {
        bPlayerDetected = false;
        if (fiveSession && (!autoRate.checked || preferred !== 5 || fiveSession.track.ended)) releaseFive();
        const video = courseVideo();
        applyRate.disabled = true;
        if (!video || video.readyState < 1 || prompt || document.hidden) {
            rateStatus.textContent = '倍速：' + (document.hidden ? '页面在后台' :
                prompt ? '请先处理' + prompt : !video ? mediaHint : '等待媒体加载');
            if (!video && !document.hidden && !prompt && apply) syncClockPlayer(manual);
            return;
        }
        // Keep the SDK's speed value and its own menu aligned with the
        // media when it exposes the exact active video or audio node.
        const controls = document.querySelector('.bplayer-control-wrap');
        const time = controls && readTimes(controls.textContent);
        const bjy = autoRate.checked && time && findBPlayer(controls, time);
        if (bjy && (bjy.video === video || bjy.audio === video)) {
            if (!manual && !started(video)) {
                showRate(video, '（等待开始播放后应用偏好）');
                return;
            }
            if (apply) {
                sessions.set(video, {source:video.srcObject || video.currentSrc});
                syncClockPlayer(manual, bjy);
            }
            return;
        }
        menuAttempt = clockRequest = null;
        if (!autoRate.checked) {
            showRate(video, '（自动倍速已关闭，保留当前速度）');
            return;
        }
        if (lockRate.checked && Number.isFinite(video.playbackRate)) {
            syncLocked(video, manual);
            return;
        }
        if (restricted(video) || typeof video.playbackRate !== 'number') {
            showRate(video, '（倍速受限或不支持）');
            return;
        }
        const source = video.srcObject || video.currentSrc;
        let session = sessions.get(video);
        const same = session && !session.locked && session.source === source && session.rate === preferred;
        applyRate.disabled = video.playbackRate === preferred || Boolean(same && session.refused);
        if (!manual && (!session || session.source !== source) && (video.paused || !started(video))) {
            showRate(video, '（等待开始播放后应用偏好）');
            return;
        }
        if (apply && (!same || (manual && !applyRate.disabled))) {
            session = {source, rate:preferred, refused:false};
            sessions.set(video, session);
            try {
                const write = rateWriter(video, preferred);
                if (!write) session.refused = true;
                else Promise.resolve(write()).then(result => {
                    if (result === false) session.refused = true;
                }, () => session.refused = true);
            } catch { session.refused = true; }
        }
        applyRate.disabled = video.playbackRate === preferred || Boolean(session?.refused);
        showRate(video, session?.refused ? '（播放器受限或不支持）' :
            video.playbackRate !== preferred ? '（未达到偏好，可手动应用。若仍回到原速，请遵循平台设置）' : '');
    }
    const ratePattern = /^(\d+(?:\.\d+)?)\s*(?:[x×]|倍速?)$/i;
    let menuAttempt;
    function menuOptions(controls, trigger) {
        const choices = [];
        const group = trigger.parentElement.closest('[class*="speed"],[class*="playback-rate"]');
        for (const el of controls.querySelectorAll('li,button,a,div,span,[role=option],[role=menuitem]')) {
            // CSS :hover cannot be set by dispatching synthetic events.
            // Only consider collapsed items belonging to this speed control.
            const listed = group && group.contains(el) && el.closest('li,[role=option],[role=menuitem]');
            if (el === trigger || el.childElementCount || (!visible(el) && !listed) ||
                el.closest(':disabled,[aria-disabled=true],.disabled,[inert]')) continue;
            const match = el.textContent.trim().match(ratePattern);
            if (!match || (!el.closest('li,[role=option],[role=menuitem],[class*="speed"],[class*="rate"]') &&
                !el.matches('button,a'))) continue;
            const rate = Number(match[1]);
            if (rate >= 1 && rate <= preferred) choices.push({el, rate});
        }
        return choices.sort((a,b) => b.rate - a.rate);
    }
    function useSpeedMenu(controls, time, manual) {
        if (time.now >= time.end || (!manual && (!clockWatch || clockWatch.steps < 2))) return;
        const previous = menuAttempt;
        const same = previous && previous.controls === controls && previous.end === time.end &&
            previous.preferred === preferred && time.now >= previous.pos;
        if (same) previous.pos = time.now;
        // The control bar often fades before the playback clock has two samples.
        // Look only for the labelled native control within this player.
        const trigger = nativeSpeed() || Array.from(controls.querySelectorAll(
            '[class*="speed"] *,[class*="playback-rate"] *'
        )).find(el => !el.childElementCount && !el.closest('li,[role=option],[role=menuitem]') &&
            (el.textContent.trim() === '倍速' || ratePattern.test(el.textContent.trim())));
        if (same && previous.selected && !manual) {
            applyRate.disabled = false;
            rateStatus.textContent = previous.message;
            return;
        }
        if (!trigger || trigger.closest(':disabled,[aria-disabled=true],.disabled,[inert]')) return;
        applyRate.disabled = false;
        if (same && previous.busy) return;
        const attempt = same && !manual ? previous :
            (menuAttempt = {controls, end:time.end, preferred, pos:time.now});
        function choose() {
            if (menuAttempt !== attempt || preferred !== attempt.preferred || !autoRate.checked ||
                document.hidden || !controls.isConnected || promptText() || courseVideo()) return false;
            const current = readTimes(controls.textContent);
            if (!current || current.end !== attempt.end || current.now < attempt.pos ||
                current.now >= current.end || !trigger.isConnected || attempt.selected) return false;
            const options = menuOptions(controls, trigger);
            const best = options[0];
            if (!best || (best.rate === 1 && preferred > 1) || options[1]?.rate === best.rate) return false;
            attempt.selected = true;
            attempt.message = '已请求原生 ' + best.rate + '×' +
                (best.rate < preferred ? '（未提供 ' + preferred + '×）' : '') + '，请核对进度估算';
            best.el.click();
            rateStatus.textContent = attempt.message;
            clockSample = null;
            return true;
        }
        if (choose()) return;
        rateStatus.textContent = '请将鼠标移到播放器“倍速”上展开选项';
        if (attempt.opened || trigger.textContent.trim() !== '倍速') return;
        attempt.opened = attempt.busy = true;
        trigger.dispatchEvent(new MouseEvent('mouseover', {bubbles:true}));
        for (let el = trigger; el && el !== controls; el = el.parentElement) {
            el.dispatchEvent(new MouseEvent('mouseenter'));
        }
        setTimeout(() => {
            attempt.busy = false;
            if (!choose() && manual && menuAttempt === attempt && trigger.isConnected &&
                !document.hidden && autoRate.checked && !promptText() && !courseVideo()) {
                trigger.click();
            }
        }, 150);
    }

    function nativeSpeed() {
        const player = document.querySelector('.bplayer-control-wrap');
        if (!player) return null;
        const nodes = Array.from(player.querySelectorAll('button, a, div, span, li, label, [role=button]'));
        const candidates = nodes.filter(e => {
            if (e.childElementCount || !visible(e)) return false;
            const t = e.textContent.trim().toLowerCase();
            return t === '倍速' || ratePattern.test(t);
        });
        return candidates.find(e => e.textContent.trim() === '倍速') || candidates.find(e => e.matches('button, a, [role=button]')) || candidates[0] || null;
    }
    speedLocate.addEventListener('click', e => {
        if (!e.isTrusted || document.hidden || promptText()) return;
        const target = nativeSpeed();
        if (!target) {
            speedInfo.textContent = '未发现可见倍速入口，请先将鼠标移到视频控制栏。';
            return;
        }
        const old = target.style.outline;
        target.scrollIntoView({block:'nearest'});
        target.style.outline = '3px solid #ff9800';
        setTimeout(() => { target.style.outline = old; }, 4000);
        speedInfo.textContent = '已定位原生倍速入口，请在播放器中选择。';
        speedInfo.dataset.located = '1';
    });
    function updateSpeed(prompt) {
        measureSpeed(prompt);
        syncRate(prompt);
        const target = nativeSpeed();
        speedLocate.disabled = Boolean(prompt) || !target;
        speedLocate.style.opacity = speedLocate.disabled ? '0.5' : '1';
        if (!target || prompt) delete speedInfo.dataset.located;
        speedInfo.textContent = target ? (speedInfo.dataset.located ? '已定位原生倍速入口，请在播放器中选择。' : '倍速：检测到可见原生入口（' + target.textContent.trim() + '）') : '未发现原生倍速入口，以上方实测为准。';
    }
    const retryLabel = add('label', ' 首次无倍速时刷新一次');
    retryLabel.style.display = 'block';
    const autoRetry = document.createElement('input');
    autoRetry.type = 'checkbox';
    autoRetry.checked = readPreference('retry') !== '0';
    retryLabel.prepend(autoRetry);
    lockLabel.after(retryLabel);
    const retryInfo = add('div');
    retryInfo.style.color = '#ad4200';
    measured.after(retryInfo);
    let retryPlan = null;
    let hasDraft = false;
    document.addEventListener('input', event => {
        if (!panel.contains(event.target) &&
            event.target.matches('textarea,input:not([type=range]),[contenteditable]')) hasDraft = true;
    }, true);
    function cancelRetry(message = '') {
        retryPlan = null;
        retryInfo.textContent = message;
    }
    autoRetry.addEventListener('change', () => {
        savePreference('retry', autoRetry.checked ? '1' : '0');
        cancelRetry();
    });
    function retryMissingMenu(time, prompt) {
        // Wait for the actual course clock. Never reload a paused or finished page,
        // an editable form, or a player already exposing a speed interface.
        const watch = clockWatch;
        if (!time || time.now > 60 || time.end - time.now < 15 || !autoRate.checked ||
            !autoRetry.checked || preferred <= 1 || !watch || watch.steps < 3 ||
            watch.moved !== watch.at || measuredRate <= 0 || measuredRate > 1.2 ||
            document.hidden || hasDraft || navigationBlocked(prompt) || !applyRate.disabled ||
            bPlayerDetected || menuAttempt || clockRequest || !speedLocate.disabled ||
            !document.querySelector('.lessonList .listItem')) return cancelRetry();
        const area = watch.controls.parentElement;
        if (!area || explicitSpeedLimit(area) || window.player?.supportsPlaybackRate === false ||
            area.querySelector('[controlslist~=noplaybackrate],[data-allow-playback-rate=false],[data-disable-playback-rate=true]') ||
            /倍速|播放速度|playback rate/i.test(watch.controls.textContent)) return cancelRetry();
        const current = document.querySelector('.lessonList .listItem:is(.active,.current,.playing,[aria-current=true])');
        const name = breadcrumbLesson() || (current && lessonTitle(current));
        if (!name) return cancelRetry();
        // Tab-local marker survives a reload even if the site rotates its URL.
        const key = 'huayi.speed.retry.' + time.end + '.' + name;
        try {
            if (sessionStorage.getItem(key)) return cancelRetry('本节已刷新一次，仍无倍速入口，继续按实际速度播放。');
            const now = performance.now();
            if (retryPlan?.key !== key || retryPlan.watch !== watch || retryPlan.url !== location.href) {
                retryPlan = {key, watch, url:location.href, until:now + 3000};
            }
            const left = Math.ceil((retryPlan.until - now) / 1000);
            if (left > 0) {
                retryInfo.textContent = '未加载倍速菜单，' + left + ' 秒后刷新本节。取消勾选可停止。';
                return;
            }
            sessionStorage.setItem(key, '1');
            if (sessionStorage.getItem(key) !== '1') return cancelRetry();
        } catch { return cancelRetry('无法保存重试状态，已取消自动刷新。'); }
        cancelRetry();
        if (autoNext.checked) requestStart(name);
        location.reload();
    }
    function promptText() {
        const checks = /(?:请|需要|进行|完成|开始|参加|前往|通过).{0,14}(?:身份验证|人脸识别|人脸验证|活体检测|随堂测验|随堂测试|随堂练习|课中答题|课后测试|考试|考核|验证码|签到)/;
        const phrases = [
            '请您对本课程进行评价',
            '本课程还有课后作业未完成',
            '是否前往作答'
        ];
        for (const e of document.querySelectorAll('div, p, span, h1, h2, h3, h4, label, strong')) {
            if (panel.contains(e) || e.childElementCount > 3) continue;
            const t = e.textContent.trim();
            if (t.length > 100) continue;
            if (checks.test(t) && !e.closest('.lessonList') && visible(e)) return '考核或验证';
            if (!phrases.some(x => t.includes(x))) continue;
            if (!visible(e)) continue;
            return t.includes(phrases[0]) ? '评价' : '作业';
        }
        return '';
    }
    const deferLabel = add('label', ' 自动稍后作答');
    deferLabel.style.display = 'block';
    const autoDefer = document.createElement('input');
    autoDefer.type = 'checkbox';
    autoDefer.checked = true;
    try { autoDefer.checked = localStorage.getItem('huayi.homework.defer') !== '0'; } catch {}
    deferLabel.prepend(autoDefer);
    ratingsBox.before(deferLabel);
    let pendingDefer = null;
    let deferred = false;
    autoDefer.addEventListener('change', () => {
        pendingDefer = null;
        try { localStorage.setItem('huayi.homework.defer', autoDefer.checked ? '1' : '0'); } catch {}
    });
    function deferButton() {
        // Only the optional end-of-lesson question, never a quiz or its close icon.
        const phrase = '本课程还有课后作业未完成';
        const hits = Array.from(document.querySelectorAll('p,span,div,h2,h3,strong')).filter(el =>
            !panel.contains(el) && el.textContent.includes(phrase) && visible(el) &&
            !Array.from(el.children).some(child => child.textContent.includes(phrase)));
        if (hits.length !== 1) return null;
        const textOf = el => (el.innerText || '').replace(panel.innerText, '').trim();
        const caption = el => (el.value || el.innerText || '').trim();
        for (let box = hits[0]; box && box !== document.body; box = box.parentElement) {
            const text = textOf(box);
            if (text.length > 180 || /必做|必须|不可|不能|无法|考试|考核|验证|测验|签到/.test(text)) return null;
            if (text.includes('是否前往作答')) {
                const actions = Array.from(box.querySelectorAll('button,a,input[type=button],[role=button],div,span'))
                    .filter(el => !panel.contains(el) && !el.childElementCount && visible(el));
                const later = actions.filter(el => /^(稍后作答|稍后再说|稍后再答|暂不作答|稍后完成|跳过|跳过课后作业)$/.test(caption(el)));
                const answer = actions.filter(el => /^(待答题|前往作答|立即作答|去作答)$/.test(caption(el)));
                if (answer.length === 1) later.push(...actions.filter(el => /^(关闭|取消)$/.test(caption(el))));
                if (later.length > 1) return null;
                if (later.length === 1) {
                    return later[0].closest(':disabled,[aria-disabled=true],.disabled,[inert]') ? null : later[0];
                }
            }
            if (box.matches('dialog,[role=dialog],[aria-modal=true]')) break;
        }
        return null;
    }
    function updateHomework(prompt, time) {
        const manual = '请在原网页处理课后作业。';
        if (time && time.now < time.end) deferred = false;
        const allowed = prompt === '作业' && time && time.now >= time.end && autoDefer.checked &&
            !document.hidden && !ratingBusy && !submitPending && !deferred;
        const button = allowed && deferButton();
        if (!button) {
            pendingDefer = null;
            return manual;
        }
        if (pendingDefer?.button !== button || pendingDefer.url !== location.href) {
            pendingDefer = {button, url:location.href, at:performance.now()};
        }
        if (performance.now() - pendingDefer.at < 1800) return '即将选择稍后作答，可取消勾选。';
        deferred = true;
        pendingDefer = null;
        button.click();
        return '已请求稍后作答，等待弹窗关闭。';
    }
    // Limit rating actions to the visible end-of-course evaluation dialog.
    // Match the four distinct labeled rows and exactly five recognizable star controls per row.
    const ratingTitle = '请您对本课程进行评价';
    let ratingBusy = false;
    let ratingDialog = null;
    let prepared = null;
    let submitPending = false;
    function clearPrepared() {
        prepared = null;
        confirmRating.style.display = 'none';
    }
    // Opt-in is local to this browser. Never infer consent from the score.
    const autoLabel = add('label', ' 自动提交五星评价');
    const autoStars = document.createElement('input');
    autoStars.type = 'checkbox';
    const autoKey = 'huayi.rating.autoFive';
    try { autoStars.checked = localStorage.getItem(autoKey) === '1'; } catch {}
    autoLabel.prepend(autoStars);
    ratingsBox.before(autoLabel);
    let autoAttempted = false;
    let autoTimer;
    let autoGeneration = 0;
    function cancelAuto() {
        clearTimeout(autoTimer);
        autoTimer = null;
        autoGeneration++;
        if (ratingMessage.textContent.startsWith('即将自动提交')) ratingMessage.textContent = '已取消自动提交。';
    }
    autoStars.addEventListener('change', event => {
        cancelAuto();
        if (!event.isTrusted) return;
        try { localStorage.setItem(autoKey, autoStars.checked ? '1' : '0'); }
        catch { ratingMessage.textContent = '自动评价设置仅本页有效。'; }
        if (!ratingBusy && !submitPending) ratingMessage.textContent = '';
    });
    function userEdited() {
        autoAttempted = true;
        cancelAuto();
        clearPrepared();
    }
    ratingInputs.forEach(input => input.addEventListener('change', userEdited));
    document.addEventListener('click', event => {
        if (event.isTrusted && !panel.contains(event.target) &&
            (ratingDialog || findRatingDialog()?.root)?.contains(event.target)) userEdited();
    }, true);
    function readyForAuto(dialog, url, generation) {
        const time = snapshot();
        return autoStars.checked && generation === autoGeneration && !document.hidden &&
            location.href === url && time && time.now >= time.end &&
            promptText() === '评价' && findRatingDialog()?.root === dialog.root &&
            ratingInputs.every(input => input.value === '5');
    }
    function scheduleRating(dialog, finished) {
        if (!finished || !dialog || document.hidden || !autoStars.checked) {
            cancelAuto();
            return;
        }
        if (autoAttempted || autoTimer || ratingBusy || submitPending || prepared ||
            !ratingInputs.every(input => input.value === '5') || !ratingRows(dialog.root)) return;
        const url = location.href;
        const generation = autoGeneration;
        ratingMessage.textContent = '即将自动提交四项五星，改分或关闭开关可取消。';
        autoTimer = setTimeout(() => {
            autoTimer = null;
            if (!readyForAuto(dialog, url, generation) || ratingBusy || submitPending || autoAttempted) return;
            autoAttempted = true;
            applyScores({dialog, url, generation});
        }, 1200);
    }

    function findRatingDialog() {
        const headings = Array.from(document.querySelectorAll('div, p, span, h1, h2, h3, h4, label, strong')).filter(e =>
            !panel.contains(e) && visible(e) && e.textContent.trim() === ratingTitle);
        for (const heading of headings) {
            for (let p = heading, depth = 0; p && p !== document.body && depth < 10; p = p.parentElement, depth++) {
                const t = p.innerText || '';
                if (t.length > 250 || !ratingNames.every(n => t.includes(n))) continue;
                const submit = Array.from(p.querySelectorAll('button, a, input[type=button], input[type=submit], [role=button], div, span')).filter(e =>
                    visible(e) && !panel.contains(e) && e.childElementCount === 0 && (e.value || e.textContent || '').trim() === '提交');
                if (submit.length === 1) return {root:p, submit:submit[0]};
            }
        }
        return null;
    }
    function starLike(e) {
        const t = [e.getAttribute('class'), e.getAttribute('aria-label'), e.getAttribute('title'), e.textContent].filter(Boolean).join(' ').toLowerCase();
        return ['star', 'rate', '星', '★', '☆'].some(k => t.includes(k));
    }
    function starGroups(row) {
        // Prefer a group of five sibling controls so nested icons are not counted twice.
        const groups = [];
        for (const p of [row, ...row.querySelectorAll('*')]) {
            const kids = Array.from(p.children).filter(visible);
            if (kids.length !== 5) continue;
            if (!kids.every(k => starLike(k) || Array.from(k.querySelectorAll('*')).some(starLike))) continue;
            if (kids.some(k => k.textContent.trim().length > 25)) continue;
            groups.push(kids);
        }
        // Nested equivalent groups may exist; ambiguous groups are not operated.
        if (groups.length === 1) return groups[0];
        return null;
    }
    function nativeRatingRows(root) {
        // Observed on the actual page: div.pj_box_pj > ... > dl > dd > i.
        // Never include the helper panel or the separate public rating widget.
        const scopes = Array.from(root.querySelectorAll('.pj_box_pj')).filter(visible);
        if (root.matches('.pj_box_pj') && visible(root)) scopes.unshift(root);
        if (!scopes.length) return null;
        const rows = [];
        for (const name of ratingNames) {
            const matches = Array.from(new Set(scopes.flatMap(scope => Array.from(scope.querySelectorAll('dl'))))).filter(dl => {
                if (!visible(dl)) return false;
                const dt = Array.from(dl.children).filter(e => e.tagName === 'DT');
                const labelText = dt.length === 1 ? dt[0].textContent.trim() : '';
                if (labelText === name) return true;
                const text = dl.innerText || '';
                return text.includes(name) && !ratingNames.some(other => other !== name && text.includes(other));
            });
            if (matches.length !== 1) return null;
            const stars = Array.from(matches[0].querySelectorAll('dd > i')).filter(visible);
            if (stars.length !== 5 || !stars.every(e => typeof e.click === 'function')) return null;
            if (!stars.every(e => e.parentElement === stars[0].parentElement)) return null;
            rows.push(stars);
        }
        return new Set(rows.flat()).size === 20 ? rows : null;
    }
    function ratingRows(root) {
        const native = nativeRatingRows(root);
        if (native) return native;
        const results = [];
        for (const name of ratingNames) {
            const labels = Array.from(root.querySelectorAll('*')).filter(e => e.childElementCount === 0 && visible(e) && e.textContent.trim() === name);
            const candidates = [];
            for (const label of labels) {
                for (let p = label.parentElement; p && p !== root; p = p.parentElement) {
                    const text = p.innerText || '';
                    if (ratingNames.some(other => other !== name && text.includes(other))) break;
                    const group = starGroups(p);
                    if (group) { candidates.push(group); break; }
                }
            }
            if (candidates.length !== 1) return null;
            results.push(candidates[0]);
        }
        if (new Set(results.flat()).size !== 20) return null;
        return results;
    }
    function targetStar(e) {
        const inner = Array.from(e.querySelectorAll('button, a, [role=radio], [role=button], input, i, svg')).filter(x => visible(x) && starLike(x));
        return inner.length === 1 && typeof inner[0].click === 'function' ? inner[0] : e;
    }
    function scoreSelected(group, score) {
        // Verify conventional selected/filled star states; unknown widgets fail closed.
        const isSelected = e => {
            if (e.getAttribute('aria-checked') === 'true' || e.getAttribute('aria-pressed') === 'true') return true;
            const cls = (e.getAttribute('class') || '').toLowerCase().split(' ');
            return cls.some(c => ['active','selected','checked','filled','on','full','layui-icon-rate-solid','ant-rate-star-full','el-icon-star-on','ivu-rate-star-full','is-active','is-selected','is-checked','star-on','star-full','star-active','star-selected','icon-star-fill'].includes(c));
        };
        const directRadio = group.map(k => [k,...k.querySelectorAll('[role=radio],input[type=radio]')].some(x => x.getAttribute('aria-checked') === 'true' || x.checked === true));
        if (directRadio.filter(Boolean).length === 1 && directRadio[score-1]) return true;
        const states = group.map(k => [k, ...k.querySelectorAll('*')].some(isSelected));
        if (states.some(Boolean) || directRadio.some(Boolean)) {
            return states.every((v,i) => v === (i < score));
        }
        // Some course dialogs paint stars with CSS backgrounds. Check the
        // feedback in this one labelled row, never the public rating widget.
        const row = group[0].closest('dl');
        if (score !== 5 || !row || !group.every(el => el.closest('dl') === row)) return false;
        const feedback = (row.innerText || '').replace(/\s/g, '').replace(/[★☆]/g, '');
        return ratingNames.some(name => feedback === name + '非常满意');
    }
    fillRating.addEventListener('click', event => {
        if (!event.isTrusted) return;
        userEdited();
        applyScores();
    });
    async function applyScores(auto) {
        const valid = () => !auto || readyForAuto(auto.dialog, auto.url, auto.generation);
        if (!valid() || document.hidden || ratingBusy || submitPending || promptText() !== '评价') return;
        const time = snapshot();
        if (!time || time.now < time.end) return;
        const scores = ratingInputs.map(i => Number(i.value));
        if (scores.some(n => n < 1 || n > 5)) {
            ratingMessage.textContent = '请先按实际体验选择四项评分。';
            return;
        }
        const dialog = findRatingDialog();
        const groups = dialog && ratingRows(dialog.root);
        if (!groups) {
            ratingMessage.textContent = '尚不能可靠识别本页星级控件，请在原网页评价并提交。';
            return;
        }
        const review = ratingNames.map((n,i) => n + '：' + scores[i] + '星').join('；');
        if (!auto && !window.confirm('请确认以下评分符合本节实际学习体验：' + review + '。确认后填写到原网页，仅在能核实评分时提交。')) return;
        clearPrepared();
        ratingBusy = true;
        fillRating.disabled = true;
        try {
            if (document.hidden || promptText() !== '评价' || findRatingDialog()?.root !== dialog.root) return;
            for (let i = 0; i < 4; i++) {
                if (!valid()) return;
                const current = ratingRows(dialog.root);
                if (document.hidden || !current || !dialog.root.isConnected || !visible(dialog.root)) throw new Error('评价控件发生变化');
                targetStar(current[i][scores[i]-1]).click();
                await new Promise(resolve => setTimeout(resolve, 120));
            }
            let confirmed = false;
            for (let pass = 0; pass < 6; pass++) {
                await new Promise(resolve => setTimeout(resolve, 200));
                if (!valid()) return;
                const verified = ratingRows(dialog.root);
                if (!verified || document.hidden || promptText() !== '评价' || findRatingDialog()?.root !== dialog.root) {
                    ratingMessage.textContent = '评分控件发生变化，请在原网页核对并手动提交。';
                    return;
                }
                confirmed = verified.every((group,i) => scoreSelected(group,scores[i]));
                if (confirmed) break;
            }
            if (!confirmed) {
                prepared = {root:dialog.root, scores:scores.slice(), url:location.href};
                confirmRating.style.display = 'block';
                ratingMessage.textContent = '已填写星级，但无法自动核实选中样式。请查看原网页四项星级，确认无误后点击上方核对提交按钮。';
                return;
            }
            const currentDialog = findRatingDialog();
            if (!currentDialog || currentDialog.root !== dialog.root || currentDialog.submit.disabled || currentDialog.submit.getAttribute('aria-disabled') === 'true' || !visible(currentDialog.submit)) return;
            requestRatingSubmit(currentDialog);

        } catch (error) {
            ratingMessage.textContent = '未完成提交，请核对原网页评分并手动处理。';
        } finally {
            ratingBusy = false;
            fillRating.disabled = false;
        }
    }
    function requestRatingSubmit(dialog) {
        const button = dialog.submit;
        if (submitPending || !button.isConnected || !visible(button) || button.disabled || button.getAttribute('aria-disabled') === 'true' || typeof button.click !== 'function') {
            ratingMessage.textContent = '原网页提交按钮不可用，请在原网页处理。';
            return;
        }
        autoAttempted = true;
        submitPending = true;
        clearPrepared();
        ratingMessage.textContent = '已请求原网页提交，等待平台反馈。';
        try { button.click(); }
        catch (error) { ratingMessage.textContent = '提交请求失败，请使用原网页按钮。'; }
        setTimeout(() => {
            submitPending = false;
            if (promptText() === '评价' && findRatingDialog()?.root === dialog.root) {
                ratingMessage.textContent = '评价窗口仍未关闭，无法确认提交成功。请直接点击原网页提交按钮。';
                if (button.isConnected && visible(button)) {
                    const old = button.style.outline;
                    button.style.outline = '3px solid #ff9800';
                    button.scrollIntoView({block:'nearest'});
                    setTimeout(() => { button.style.outline = old; }, 3500);
                }
            }
        }, 1800);
    }
    confirmRating.addEventListener('click', event => {
        if (!event.isTrusted || document.hidden || ratingBusy || submitPending || !prepared) return;
        const dialog = findRatingDialog();
        const time = snapshot();
        if (!dialog || dialog.root !== prepared.root || prepared.url !== location.href || promptText() !== '评价' || !time || time.now < time.end || !ratingRows(dialog.root) || ratingInputs.some((input,i) => Number(input.value) !== prepared.scores[i])) {
            clearPrepared();
            ratingMessage.textContent = '课程或评分已变化，请重新填写并核对。';
            return;
        }
        const review = ratingNames.map((name,i) => name + '：' + prepared.scores[i] + '星').join('；');
        if (!window.confirm('请确认原网页实际显示的四项评分与以下一致，且符合本节学习体验：' + review + '。确认后提交。')) return;
        if (findRatingDialog()?.root !== dialog.root || document.hidden) return;
        requestRatingSubmit(dialog);
    });
    function updateRating(prompt, finished) {
        const dialog = prompt === '评价' && finished ? findRatingDialog() : null;
        const progress = snapshot();
        if (progress && progress.now < progress.end) autoAttempted = false;
        if ((dialog?.root || null) !== ratingDialog && !ratingBusy) {
            clearPrepared();
            cancelAuto();
            ratingInputs.forEach(i => { i.value = '5'; });
            ratingMessage.textContent = '';
            ratingDialog = dialog?.root || null;
        }
        scheduleRating(dialog, finished);
        ratingsBox.style.display = prompt === '评价' && finished ? 'block' : 'none';
        fillRating.disabled = ratingBusy || submitPending || !dialog;
        confirmRating.disabled = ratingBusy || submitPending || !dialog;
        if (prompt === '评价' && finished && !dialog) ratingMessage.textContent = '未定位提交按钮，请使用原网页评价。';
    }
    function snapshot() {
        const player = document.querySelector('.bplayer-control-wrap');
        return player && readTimes(player.textContent);
    }
    // The first-pending mode can also resume a finished page. Remember the
    // lessons already left in this automatic chain while the site updates its list.
    const leftLessons = new Set();
    let watchedEnd = null;
    let countdown = null;
    let advanceResult = '';
    function stopCountdown(message) {
        countdown = null;
        cancelNext.hidden = true;
        queueInfo.textContent = message;
    }
    function finishAdvance(message) {
        advanceResult = message;
        stopCountdown(message);
    }
    cancelNext.addEventListener('click', () => finishAdvance('已取消本次切课。'));
    autoNext.addEventListener('change', () => {
        try { localStorage.setItem('huayi.autoNext', autoNext.checked ? '1' : '0'); } catch {}
        autoFirst.disabled = !autoNext.checked;
        if (!autoNext.checked) clearStart();
        stopCountdown(autoNext.checked ? '已开启连续播放' : '已关闭连续播放');
    });
    autoFirst.addEventListener('change', () => {
        try { localStorage.setItem('huayi.autoFirst', autoFirst.checked ? '1' : '0'); } catch {}
        stopCountdown('');
    });
    document.addEventListener('visibilitychange', () => stopCountdown(''));

    function lessonTitle(row) {
        const title = row.querySelector('h1,h2,h3,h4,h5,.lessonName,.lesson-title,.title');
        return title?.innerText.trim() || label(row);
    }
    // Carry only a short-lived, tab-local playback request across a full
    // navigation. Never start an arbitrary video just because it is paused.
    const startKey = 'huayi.next.start';
    let startRequest = null;
    let startHint = '';
    let lastOpened = '';
    function clearStart() {
        startRequest = null;
        try { sessionStorage.removeItem(startKey); } catch {}
    }
    try {
        const stored = JSON.parse(sessionStorage.getItem(startKey));
        clearStart();
        if (stored?.until > Date.now() && typeof stored.name === 'string') {
            startRequest = stored;
            lastOpened = stored.name;
            if (Array.isArray(stored.left)) stored.left.forEach(name => leftLessons.add(name));
        }
    } catch { clearStart(); }
    function requestStart(name) {
        lastOpened = name;
        startHint = '';
        startRequest = {name, left:[...leftLessons], until:Date.now() + 25000};
        try { sessionStorage.setItem(startKey, JSON.stringify(startRequest)); } catch {}
    }
    function startNext(time, block) {
        if (startHint && (clockWatch?.steps > 0 || sample?.video && !sample.video.paused)) startHint = '';
        if (!startRequest) return;
        if (!autoNext.checked || Date.now() > startRequest.until) return clearStart();
        if (!time || document.hidden || block || time.now >= time.end) return;
        const controls = document.querySelector('.bplayer-control-wrap');
        if (!controls) return;
        const video = courseVideo(true);
        if ((video && !video.paused) || clockWatch?.steps > 0) return clearStart();
        const playButton = Array.from(controls.querySelectorAll(
            '[title="播放"],[aria-label="播放"],[aria-label="Play"],.bplayer-btn-play,.bplayer-play'
        )).find(el => visible(el) && !el.closest(':disabled,[aria-disabled=true],.disabled') &&
            !/暂停|pause/i.test([el.title,el.getAttribute('aria-label'),el.className,el.textContent].join(' ')));
        if (!playButton && (!video || video.ended || !video.readyState)) {
            startHint = '若未自动开播，请点击播放器开始播放。';
            return;
        }
        clearStart();
        const blocked = () => { startHint = '未自动开播，请点击播放器开始播放。'; };
        try {
            if (playButton) playButton.click();
            else Promise.resolve(video.play()).catch(blocked);
        } catch { blocked(); }
    }
    function breadcrumbLesson() {
        const crumb = document.querySelector('.breadcrumb,.el-breadcrumb,.crumbs,[class*="breadcrumb"]') ||
            Array.from(document.querySelectorAll('div,p,nav,span')).find(el =>
                !panel.contains(el) && el.textContent.length < 200 &&
                /^\s*当前位置[：:]/.test(el.textContent) && /[>›]/.test(el.textContent) && visible(el));
        return crumb?.innerText.split(/[>›/]/).pop().trim();
    }
    function nextLesson(rows, first = false) {
        const lists = Array.from(document.querySelectorAll('.lessonList')).filter(visible);
        if (lists.length !== 1) return null;
        const items = Array.from(lists[0].querySelectorAll('.listItem'));
        const current = items.filter(item =>
            item.matches('.active,.current,.playing,.selected,[aria-current=true],[aria-current=page]'));
        if (current.length > 1) return null;
        let index = items.indexOf(current[0]);
        if (index === -1) {
            const title = breadcrumbLesson();
            if (title) index = items.findIndex(item => lessonTitle(item) === title);
        }
        if (index === -1 && lastOpened) index = items.findIndex(item => lessonTitle(item) === lastOpened);
        if (first) {
            const here = breadcrumbLesson();
            return items.find((item,i) => {
                if (i === index || !rows.includes(item) || !visible(item)) return false;
                const name = lessonTitle(item);
                return name !== here && name !== lastOpened && !leftLessons.has(name);
            }) || null;
        }
        // Some directories list only the remaining lessons and omit the active one.
        return items.slice(index + 1).find(row => rows.includes(row) && visible(row)) || null;
    }
    function navigationBlocked(prompt) {
        if (prompt) return prompt;
        if (ratingBusy || submitPending) return '评价提交';
        const dialogs = 'dialog[open],[role=dialog],[aria-modal=true],.el-message-box,.el-dialog,.layui-layer,.ant-modal';
        if (Array.from(document.querySelectorAll(dialogs)).some(el => !panel.contains(el) && visible(el))) return '页面弹窗';
        return '';
    }
    function openLesson(row, name) {
        const target = Array.from(row.querySelectorAll('a,h1,h2,h3,h4,h5,div,span,p')).find(el =>
            el.childElementCount === 0 && el.textContent.trim() === name && visible(el) && !el.closest('.likeNumber'));
        row.scrollIntoView({block:'nearest'});
        (target || row).click();
    }
    function eligibleLesson(row, name) {
        return name && name !== '请查看右侧目录' && !row.matches('.locked,.disabled,[aria-disabled=true],[inert]') &&
            !/^(课后作业|随堂测验|考试|考核|身份验证)/.test(name);
    }
    function enterPending(row, name) {
        const active = document.querySelector('.lessonList .listItem:is(.active,.current,.playing,.selected,[aria-current=true],[aria-current=page])');
        const here = (active && lessonTitle(active)) || breadcrumbLesson() || lastOpened;
        if (here) leftLessons.add(here);
        finishAdvance('已请求进入：' + name + '。如未跳转，请点击目录。');
        requestStart(name);
        openLesson(row, name);
    }
    function updateAdvance(time, rows, prompt) {
        if (time && time.now < time.end) {
            watchedEnd = time.end;
            advanceResult = '';
        }
        if (!autoNext.checked) {
            clearStart();
            startHint = '';
            return stopCountdown('');
        }
        if (!time || document.hidden) return stopCountdown('');
        const block = navigationBlocked(prompt);
        startNext(time, block);
        if (block) return stopCountdown('连播等待处理：' + block);
        if (advanceResult) return stopCountdown(advanceResult);
        const first = autoFirst.checked;
        const row = nextLesson(rows, first);
        const playHint = time.now < time.end ? startHint : '';
        if (!row) {
            const endHint = rows.length ? '没有下一节待学课程或目录不明确。' : '当前目录没有待学课程。';
            return stopCountdown(playHint + endHint);
        }
        if (playHint) return stopCountdown(playHint);
        const name = lessonTitle(row);
        if (!eligibleLesson(row, name)) return stopCountdown('下一项需要手动处理。');
        if (time.now < time.end) return stopCountdown((first ? '首个待学课程：' : '下一节：') + name);
        if (watchedEnd !== time.end && (!first || startRequest)) return stopCountdown('未检测到本节播放过程，请手动切课。');
        const now = performance.now();
        if (!countdown || countdown.row !== row || countdown.name !== name || countdown.url !== location.href) {
            countdown = {row, name, url:location.href, until:now + 5000};
        }
        const left = Math.ceil((countdown.until - now) / 1000);
        if (left > 0) {
            queueInfo.textContent = left + ' 秒后进入：' + name;
            cancelNext.hidden = false;
            return;
        }
        // All conditions and the target above are re-evaluated on every tick.
        enterPending(row, name);
    }
    go.addEventListener('click', e => {
        if (!e.isTrusted || document.hidden || promptText()) return;
        const time = snapshot();
        if (autoNext.checked && autoFirst.checked) {
            if (!time || time.now < time.end || navigationBlocked(promptText()) || advanceResult) return;
            const target = nextLesson(pending(), true);
            if (target && eligibleLesson(target, lessonTitle(target))) enterPending(target, lessonTitle(target));
            return;
        }
        const row = pending()[0];
        if (!time || time.now < time.end || !row) return;
        const name = label(row);
        if (!window.confirm('请确认平台已记录本次观看，且已按要求处理评价和作业。是否进入：' + name + '？')) return;
        if (document.hidden || promptText() || pending()[0] !== row || !row.isConnected) return;
        finishAdvance('已手动选择课程。');
        if (autoNext.checked) requestStart(name);
        action.textContent = '已请求打开：' + name + '。若未跳转，请直接点击右侧课程标题。';
        openLesson(row, name);
    });
    let lastPrompt = '';
    let lastFinished = false;
    const originalTitle = document.title;
    function update() {
        positionPanel();
        const player = document.querySelector('.bplayer-control-wrap');
        const time = player && readTimes(player.textContent);
        const rows = pending();
        count.textContent = '当前目录未学习：' + rows.length + ' 节';
        next.textContent = rows.length ? '首个待学：' + label(rows[0]) : '当前目录未检出未学习课程';
        locate.disabled = !rows.length;
        const prompt = promptText();
        initializePlaylistRate();
        updateSpeed(prompt);
        const finished = Boolean(time && time.now >= time.end);
        updateRating(prompt, finished);
        updateAdvance(time, rows, prompt);
        retryMissingMenu(time, prompt);
        const homeworkHint = updateHomework(prompt, time);
        locate.disabled = !rows.length || Boolean(prompt);
        const first = autoNext.checked && autoFirst.checked;
        go.textContent = first ? '立即进入首个待学课程' : '确认后进入首个待学课程';
        go.disabled = !finished || Boolean(prompt) || !rows.length || (first && !countdown);
        go.style.opacity = go.disabled ? '0.5' : '1';
        if (prompt !== lastPrompt || finished !== lastFinished) {
            document.title = prompt ? '【待处理' + prompt + '】' + originalTitle : finished ? '【视频到达末尾】' + originalTitle : originalTitle;
            lastPrompt = prompt;
            lastFinished = finished;
        }
        if (!time) {
            status.textContent = '等待正式播放器时间';
            progress.textContent = remaining.textContent = '';
            note.textContent = prompt ? '请在平台手动处理' + prompt + '。' : '';
            bar.value = 0;
            return;
        }
        const percent = time.now / time.end * 100;
        status.textContent = '已连接百家云播放器';
        progress.textContent = time.current + ' / ' + time.total + ' (' + percent.toFixed(1) + '%)';
        bar.value = percent;
        const left = time.end - time.now;
        const pace = Math.round(measuredRate * 20) / 20;
        remaining.textContent = '剩余时长：' + format(left) +
            (left && !prompt && pace >= 0.25 && pace <= 5.5 ?
                ' · 预计还需 ' + format(Math.ceil(left / pace)) : '');
        note.textContent = prompt === '评价' ? '四项预选五颗星，可逐项修改。' : prompt === '作业' ? homeworkHint : finished ? '视频已到末尾，请核对平台的学习记录。' : '';
        if (!finished) action.textContent = '';
    }
    setInterval(update, 1000);
    update();
});
