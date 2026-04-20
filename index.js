/**
 * MCP 工具连接器 — SillyTavern UI Extension
 * 与 sillytavern-mcp-connector Server Plugin 配合使用
 */

const MODULE_NAME = 'mcp_connector';
const MCP_API = '/api/plugins/mcp-connector';

// ============ 常用 MCP 服务预设 ============
const PRESETS = [
    {
        label: '基础工具集',
        desc: '基础工具集',
        type: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', '/path/to/dir'],
        hint: '默认配置为文件系统。',
    },
    {
        label: '远程服务 (HTTP/SSE)',
        desc: '连接已部署的服务器',
        type: 'streamable-http',
        url: 'http://localhost:8080/mcp',
        hint: '填写已部署的 MCP 服务器地址。若为旧协议请在下拉菜单中切换为 SSE。',
    },
    {
        label: '自定义',
        desc: '完全手动配置参数',
        type: 'stdio',
        command: '',
        args: [],
        hint: '',
    },
];

// ============ API ============

async function mcpApi(method, path, body) {
    const ctx = SillyTavern.getContext();
    const opts = {
        method,
        headers: { ...ctx.getRequestHeaders(), 'Content-Type': 'application/json' },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`${MCP_API}${path}`, opts);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
}

function esc(str) {
    const d = document.createElement('div');
    d.textContent = str || '';
    return d.innerHTML;
}

// ============ 状态检测 ============

let pluginOnline = false;

async function checkPlugin() {
    try {
        const st = await mcpApi('GET', '/status');
        pluginOnline = st.sdkLoaded;
        const el = document.getElementById('mcp_status_badge');
        if (!el) return st;
        if (st.sdkLoaded) {
            el.textContent = `就绪 · ${st.connectedServers}/${st.totalServers} 已连接`;
            el.className = 'mcp-badge mcp-badge-ok';
        } else {
            el.textContent = '警告: SDK 未加载';
            el.className = 'mcp-badge mcp-badge-warn';
        }
        return st;
    } catch {
        pluginOnline = false;
        const el = document.getElementById('mcp_status_badge');
        if (el) { el.textContent = '服务端插件离线'; el.className = 'mcp-badge mcp-badge-err'; }
        return null;
    }
}

// ============ 服务器列表 ============

async function loadServers() {
    const c = document.getElementById('mcp_server_list');
    if (!c) return;
    try {
        const servers = await mcpApi('GET', '/servers');
        c.innerHTML = servers.length
            ? servers.map(renderCard).join('')
            : '<div class="mcp-empty">暂无服务器</div>';
    } catch (e) {
        c.innerHTML = `<div class="mcp-empty">加载失败: ${esc(e.message)}</div>`;
    }
}

function renderCard(s) {
    const on = s.status === 'connected';
    const detail = s.type === 'stdio' ? `${s.command} ${(s.args || []).join(' ')}` : (s.url || '—');
    const tc = s.type === 'stdio' ? 'stdio' : s.type === 'sse' ? 'sse' : 'http';
    return `
    <div class="mcp-server-card ${on ? 'connected' : ''}">
        <div class="mcp-card-top">
            <span class="mcp-dot ${on ? 'on' : ''}"></span>
            <span class="mcp-srv-name">${esc(s.name)}</span>
            <span class="mcp-type-tag ${tc}">${s.type}</span>
            ${on ? `<span class="mcp-tool-badge">工具数量: ${s.toolCount}</span>` : ''}
        </div>
        <div class="mcp-card-detail">${esc(detail)}</div>
        <div class="mcp-card-actions">
            ${on
            ? `<button class="menu_button" onclick="mcpDisconnect('${s.id}')">断开</button>
                   <button class="menu_button" onclick="mcpShowTools('${s.id}')">工具列表</button>`
            : `<button class="menu_button" onclick="mcpConnect('${s.id}')">连接</button>`
        }
            <button class="menu_button" onclick="mcpEditServer('${s.id}')">编辑</button>
            <button class="menu_button" onclick="mcpDeleteServer('${s.id}')">删除</button>
        </div>
        <div class="mcp-tools-panel" id="mcp-tools-${s.id}"></div>
    </div>`;
}

// ============ 连接/断开 ============

globalThis.mcpConnect = async function (id) {
    toastr.info('正在连接...');
    try {
        const res = await mcpApi('POST', `/servers/${id}/connect`);
        toastr.success(`已连接，发现 ${res.toolCount} 个工具`);
        await loadServers(); await checkPlugin();
    } catch (e) { toastr.error(`连接失败: ${e.message}`); }
};

globalThis.mcpDisconnect = async function (id) {
    try {
        await mcpApi('POST', `/servers/${id}/disconnect`);
        toastr.info('已断开');
        await loadServers(); await checkPlugin();
    } catch (e) { toastr.error(e.message); }
};

// ============ 工具列表（带开关） ============

globalThis.mcpShowTools = async function (id) {
    const panel = document.getElementById(`mcp-tools-${id}`);
    if (!panel) return;
    if (panel.classList.contains('show')) { panel.classList.remove('show'); return; }
    try {
        const tools = await mcpApi('GET', `/servers/${id}/tools`);
        const servers = await mcpApi('GET', '/servers');
        const srv = servers.find(s => s.id === id);
        const disabled = new Set(srv?.disabledTools || []);

        panel.innerHTML = tools.length
            ? tools.map(t => {
                const enabled = !disabled.has(t.name);
                return `
                <div class="mcp-tool-item">
                    <label class="mcp-tool-toggle" title="启用/禁用此工具">
                        <input type="checkbox" ${enabled ? 'checked' : ''} onchange="mcpToggleTool('${id}','${esc(t.name)}',this)">
                    </label>
                    <div class="mcp-tool-info">
                        <div class="mcp-tool-name">${esc(t.name)}</div>
                        <div class="mcp-tool-desc">${esc(t.description || '无描述')}</div>
                    </div>
                    <button class="menu_button menu_button_smaller" onclick="mcpTestTool('${id}','${esc(t.name)}')">测试</button>
                </div>`;
            }).join('')
            : '<div class="mcp-empty">该服务器无工具</div>';
        panel.classList.add('show');
    } catch (e) { toastr.error('获取工具失败: ' + e.message); }
};

globalThis.mcpToggleTool = async function (serverId, toolName, checkbox) {
    try {
        const res = await mcpApi('POST', `/servers/${serverId}/tools/${encodeURIComponent(toolName)}/toggle`);
        toastr.info(`${toolName}: ${res.enabled ? '已启用' : '已禁用'}`);
    } catch (e) {
        checkbox.checked = !checkbox.checked; // revert
        toastr.error(e.message);
    }
};

// ============ 工具测试 ============

globalThis.mcpTestTool = async function (serverId, toolName) {
    const { callGenericPopup, POPUP_TYPE } = SillyTavern.getContext();
    const html = `
    <div style="min-width:400px">
        <h3 style="margin-bottom:10px">测试工具: ${esc(toolName)}</h3>
        <label style="display:block;opacity:0.7;margin-bottom:4px">参数 (JSON):</label>
        <textarea id="mcp_test_args" class="text_pole" style="min-height:80px;font-family:monospace">{}</textarea>
        <button class="menu_button" id="mcp_test_run" style="margin-top:8px">执行</button>
        <label style="display:block;opacity:0.7;margin-top:10px;margin-bottom:4px">结果:</label>
        <pre id="mcp_test_result" style="min-height:80px;max-height:300px;overflow:auto;background:var(--SmartThemeBlurTintColor);padding:10px;border-radius:6px;font-size:12px;white-space:pre-wrap;word-break:break-all">等待执行...</pre>
    </div>`;
    const p = callGenericPopup(html, POPUP_TYPE.TEXT, '', { wide: true, okButton: '关闭' });
    requestAnimationFrame(() => {
        document.getElementById('mcp_test_run')?.addEventListener('click', async () => {
            let args;
            try { args = JSON.parse(document.getElementById('mcp_test_args')?.value || '{}'); }
            catch { toastr.error('JSON 格式错误'); return; }
            const btn = document.getElementById('mcp_test_run');
            const res = document.getElementById('mcp_test_result');
            btn.disabled = true; btn.textContent = '执行中...'; res.textContent = '执行中...';
            try {
                const r = await mcpApi('POST', '/tools/call', { serverId, toolName, arguments: args });
                res.textContent = JSON.stringify(r, null, 2);
            } catch (e) { res.textContent = '错误: ' + e.message; }
            finally { btn.disabled = false; btn.textContent = '执行'; }
        });
    });
    await p;
};

// ============ 添加/编辑（带预设） ============

globalThis.mcpAddServer = async function () {
    const { callGenericPopup, POPUP_TYPE } = SillyTavern.getContext();
    let presetHtml = '<div style="min-width:400px"><h3 style="margin-bottom:12px">选择服务类型</h3><div class="mcp-preset-grid" style="grid-template-columns: 1fr;">';
    PRESETS.forEach((p, i) => {
        presetHtml += `<div class="mcp-preset-card" onclick="window._mcpPresetPick(${i})">
            <div class="mcp-preset-label">${p.label}</div>
            <div class="mcp-preset-desc">${p.desc}</div>
        </div>`;
    });
    presetHtml += '</div></div>';

    let resolveChoice;
    const choicePromise = new Promise(r => { resolveChoice = r; });

    window._mcpPresetPick = (idx) => {
        resolveChoice(idx);
        document.querySelector('.popup-button-cancel')?.click();
    };

    callGenericPopup(presetHtml, POPUP_TYPE.TEXT, '', { okButton: '取消', wide: true });
    const presetIdx = await choicePromise;
    delete window._mcpPresetPick;

    if (presetIdx < 0 || presetIdx >= PRESETS.length) return;
    await openServerEditor(null, PRESETS[presetIdx]);
};

globalThis.mcpEditServer = async function (id) {
    try {
        const servers = await mcpApi('GET', '/servers');
        const s = servers.find(x => x.id === id);
        if (!s) return toastr.error('找不到服务器');
        await openServerEditor(s, null);
    } catch (e) { toastr.error(e.message); }
};

async function openServerEditor(existing, preset) {
    const { callGenericPopup, POPUP_TYPE } = SillyTavern.getContext();
    const isEdit = !!existing;
    const s = existing || {};
    const p = preset || {};

    const type = s.type || p.type || 'stdio';
    const isStdio = type === 'stdio';

    let hint = '';
    if (p.hint) hint = `<div class="mcp-hint">提示: ${esc(p.hint)}</div>`;

    let formData = {
        name: s.name || p.label || '',
        type: type,
        command: s.command || p.command || '',
        args: (s.args || p.args || []).join('\n'),
        env: (s.env && Object.keys(s.env).length) ? JSON.stringify(s.env, null, 2) : (p.env ? JSON.stringify(p.env, null, 2) : ''),
        url: s.url || p.url || '',
        headers: (s.headers && Object.keys(s.headers).length) ? JSON.stringify(s.headers, null, 2) : ''
    };
    window._mcpFormUpdate = (k, v) => formData[k] = v;

    const html = `
    <div style="min-width:420px">
        <h3>${isEdit ? '编辑' : '添加'} MCP 服务器</h3>
        ${hint}
        <div class="mcp-form-group">
            <label>名称 (自定义别名)</label>
            <input type="text" class="text_pole" value="${esc(formData.name)}" oninput="window._mcpFormUpdate('name', this.value)" placeholder="例如：文件助手">
        </div>
        <div class="mcp-form-group">
            <label>连接类型</label>
            <select class="text_pole" onchange="window._mcpFormUpdate('type', this.value); mcpEdTypeChange()">
                <option value="stdio" ${type === 'stdio' ? 'selected' : ''}>Stdio — 本地运行 (最常用)</option>
                <option value="sse" ${type === 'sse' ? 'selected' : ''}>SSE — 连接远程 (旧协议)</option>
                <option value="streamable-http" ${type === 'streamable-http' ? 'selected' : ''}>HTTP — 连接远程 (新协议)</option>
            </select>
        </div>
        <div id="mcp_ed_stdio" style="display:${isStdio ? 'block' : 'none'}">
            <div class="mcp-form-group">
                <label>启动命令 (通常是 npx / node / python)</label>
                <input type="text" class="text_pole" value="${esc(formData.command)}" oninput="window._mcpFormUpdate('command', this.value)" placeholder="npx">
            </div>
            <div class="mcp-form-group">
                <label>参数 (每行一个)</label>
                <textarea class="text_pole" style="min-height:70px" oninput="window._mcpFormUpdate('args', this.value)" placeholder="每行填一个参数">${esc(formData.args)}</textarea>
            </div>
            <div class="mcp-form-group">
                <label>环境变量 (选填，JSON 格式)</label>
                <textarea class="text_pole" style="min-height:40px" oninput="window._mcpFormUpdate('env', this.value)" placeholder='例如：{"API_KEY": "你的密钥"}'>${esc(formData.env)}</textarea>
            </div>
        </div>
        <div id="mcp_ed_url_f" style="display:${isStdio ? 'none' : 'block'}">
            <div class="mcp-form-group">
                <label>服务器地址</label>
                <input type="text" class="text_pole" value="${esc(formData.url)}" oninput="window._mcpFormUpdate('url', this.value)" placeholder="http://localhost:8080/sse">
            </div>
            <div class="mcp-form-group">
                <label>请求头 (选填，JSON)</label>
                <textarea class="text_pole" style="min-height:40px" oninput="window._mcpFormUpdate('headers', this.value)" placeholder='例如：{"Authorization": "Bearer xxx"}'>${esc(formData.headers)}</textarea>
            </div>
        </div>
    </div>`;

    const result = await callGenericPopup(html, POPUP_TYPE.CONFIRM, '', { okButton: '保存', cancelButton: '取消' });
    delete window._mcpFormUpdate;
    if (result !== 1) return;

    const name = formData.name.trim();
    const fType = formData.type;
    if (!name) { toastr.warning('请输入名称'); return; }

    const body = { name, type: fType };
    if (fType === 'stdio') {
        body.command = formData.command.trim();
        body.args = formData.args.split('\n').filter(Boolean);
        const envStr = formData.env.trim();
        if (envStr) { try { body.env = JSON.parse(envStr); } catch { toastr.error('环境变量 JSON 格式错误'); return; } }
        if (!body.command) { toastr.warning('请填写启动命令'); return; }
    } else {
        body.url = formData.url.trim();
        const hdr = formData.headers.trim();
        if (hdr) { try { body.headers = JSON.parse(hdr); } catch { toastr.error('请求头 JSON 格式错误'); return; } }
        if (!body.url) { toastr.warning('请填写服务器地址'); return; }
    }

    try {
        if (isEdit) { await mcpApi('PUT', `/servers/${existing.id}`, body); toastr.success('已更新'); }
        else { await mcpApi('POST', '/servers', body); toastr.success('已添加'); }
        await loadServers();
    } catch (e) { toastr.error('保存失败: ' + e.message); }
}

globalThis.mcpEdTypeChange = function () {
    const t = document.getElementById('mcp_ed_type')?.value;
    const sf = document.getElementById('mcp_ed_stdio');
    const uf = document.getElementById('mcp_ed_url_f');
    if (sf) sf.style.display = t === 'stdio' ? 'block' : 'none';
    if (uf) uf.style.display = t === 'stdio' ? 'none' : 'block';
};

globalThis.mcpDeleteServer = async function (id) {
    if (!confirm('确定删除此服务器？')) return;
    try {
        await mcpApi('DELETE', `/servers/${id}`);
        toastr.info('已删除');
        await loadServers(); await checkPlugin();
    } catch (e) { toastr.error(e.message); }
};

// ============ 导出工具 ============

globalThis.mcpExportTools = async function () {
    try {
        const tools = await mcpApi('GET', '/tools/openai');
        if (!tools.length) { toastr.warning('暂无已启用的工具'); return; }
        await navigator.clipboard.writeText(JSON.stringify(tools, null, 2));
        toastr.success(`已复制 ${tools.length} 个工具定义 (OpenAI 格式)`);
    } catch (e) { toastr.error(e.message); }
};

// ============ 调用日志 ============

globalThis.mcpShowLogs = async function () {
    const { callGenericPopup, POPUP_TYPE } = SillyTavern.getContext();
    let logs;
    try { logs = await mcpApi('GET', '/logs?limit=50'); }
    catch (e) { toastr.error(e.message); return; }

    let html = '<div style="min-width:450px"><h3 style="margin-bottom:10px">最近调用日志</h3>';
    if (!logs.length) {
        html += '<div class="mcp-empty">暂无调用记录</div>';
    } else {
        html += '<div class="mcp-log-list">';
        for (const log of logs) {
            const time = new Date(log.timestamp).toLocaleTimeString();
            const ok = log.type === 'success';
            html += `<div class="mcp-log-item ${ok ? '' : 'error'}">
                <div class="mcp-log-head">
                    <span>${ok ? '[成功]' : '[失败]'} <b>${esc(log.toolName)}</b></span>
                    <span class="mcp-log-time">${time} · ${log.durationMs}ms · ${esc(log.serverName)}</span>
                </div>
                ${log.error ? `<div class="mcp-log-err">${esc(log.error)}</div>` : ''}
                ${log.resultPreview ? `<div class="mcp-log-preview">${esc(log.resultPreview.substring(0, 200))}</div>` : ''}
            </div>`;
        }
        html += '</div>';
    }
    html += '</div>';
    await callGenericPopup(html, POPUP_TYPE.TEXT, '', { wide: true, okButton: '关闭' });
};

// ============ 初始化 ============

jQuery(async () => {
    const html = `
    <div class="mcp-extension-container">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>MCP 工具连接器</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div id="mcp_status_badge" class="mcp-badge">检测中...</div>
                <div class="mcp-actions">
                    <button class="menu_button" onclick="mcpAddServer()">添加服务器</button>
                    <button class="menu_button" onclick="mcpShowLogs()">调用日志</button>
                    <button class="menu_button" onclick="mcpExportTools()">导出工具</button>
                </div>
                <div class="mcp-section-label">服务器列表</div>
                <div id="mcp_server_list" class="mcp-server-list">
                    <div class="mcp-empty">加载中...</div>
                </div>
            </div>
        </div>
    </div>`;

    document.getElementById('extensions_settings')?.insertAdjacentHTML('beforeend', html);
    await checkPlugin();
    await loadServers();
    setInterval(checkPlugin, 30000);
});
