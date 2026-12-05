/**
 * HTMLProto API 客户端。零依赖，只用 Node 18+ 内置 fetch。
 * 所有请求用 Authorization: Bearer <token> 认证（无需浏览器会话）。
 */
import { CliError } from './config.js';

export class Api {
  constructor({ base, token }) {
    this.base = base;
    this.token = token;
  }

  async request(pathname, { method = 'GET', body, raw = false } = {}) {
    const headers = {};
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${this.base}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new CliError(`网络请求失败：${err.message}`, {
        hint: `请检查网络能否访问 ${this.base}`,
      });
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      const message = json?.error || `请求失败（HTTP ${res.status}）`;
      let hint = '';
      if (res.status === 401) hint = 'Token 无效或已吊销，请运行 `htmlproto login` 重新登录';
      else if (res.status === 403) hint = '没有权限管理该原型，确认 Token 属于正确的账户';
      else if (res.status === 413) hint = '文件过大，可压缩图片/字体或升级会员提升上限';
      else if (res.status === 429) hint = '触发频率限制，请稍后再试';
      throw new CliError(message, { status: res.status, hint });
    }
    return raw ? text : json;
  }

  me() {
    return this.request('/api/me');
  }

  listSites() {
    return this.request('/api/sites');
  }

  getSite(id) {
    return this.request(`/api/sites/${encodeURIComponent(id)}`);
  }

  upload({ files, title, visibility, password }) {
    return this.request('/api/upload', {
      method: 'POST',
      body: { files, title, visibility, password },
    });
  }

  replace(id, { files, title }) {
    return this.request(`/api/sites/${encodeURIComponent(id)}/replace`, {
      method: 'POST',
      body: { files, title },
    });
  }

  patch(id, patch) {
    return this.request(`/api/sites/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: patch,
    });
  }

  versions(id) {
    return this.request(`/api/sites/${encodeURIComponent(id)}/versions`);
  }

  restore(id, versionId) {
    return this.request(
      `/api/sites/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`,
      { method: 'POST', body: {} },
    );
  }

  community(id, { publish, summary }) {
    return this.request(`/api/sites/${encodeURIComponent(id)}/community`, {
      method: 'POST',
      body: { publish, summary },
    });
  }

  deleteSite(id) {
    return this.request(`/api/sites/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}
