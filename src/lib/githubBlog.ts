const GITHUB_API_ROOT = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';

export type BlogPublishErrorCode =
  | 'invalid-input'
  | 'invalid-response'
  | 'network-error'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'path-exists'
  | 'remote-changed'
  | 'remote-conflict'
  | 'validation-failed'
  | 'rate-limited'
  | 'http-error';

/** status 为 HTTP 状态码；输入校验和网络错误没有 HTTP 响应时使用 0。 */
export class BlogPublishError extends Error {
  readonly code: BlogPublishErrorCode;
  readonly status: number;

  constructor(code: BlogPublishErrorCode, message: string, status = 0) {
    super(message);
    this.name = 'BlogPublishError';
    this.code = code;
    this.status = status;
  }
}

export interface BlogPublishTarget {
  repository: string;
  branch: string;
}

export interface BlogPublishFile {
  path: string;
  content: string | Blob;
}

export interface PublishBlogOptions {
  target: BlogPublishTarget;
  token: string;
  postPath: string;
  files: BlogPublishFile[];
  commitMessage: string;
  previousRemoteSha?: string;
  allowOverwrite?: boolean;
  fetchImpl?: typeof fetch;
}

export interface PublishBlogResult {
  commitSha: string;
  commitUrl: string;
  remotePostSha: string;
  treeSha: string;
  repository: string;
  branch: string;
  postPath: string;
}

interface GitHubResponse {
  payload: unknown;
  status: number;
}

function invalidInput(message: string): BlogPublishError {
  return new BlogPublishError('invalid-input', message);
}

function validateRepository(repository: string): void {
  const match = /^([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)$/.exec(repository);
  if (!match || match[1] === '.' || match[1] === '..' || match[2] === '.' || match[2] === '..') {
    throw invalidInput('repository 必须是安全的 owner/repo 格式。');
  }
}

function validateBranch(branch: string): void {
  const invalid =
    !branch ||
    branch === '@' ||
    branch === 'HEAD' ||
    branch.startsWith('/') ||
    branch.endsWith('/') ||
    branch.endsWith('.') ||
    branch.includes('..') ||
    branch.includes('//') ||
    branch.includes('@{') ||
    /[\x00-\x20\x7f~^:?*\[\\]/.test(branch) ||
    branch.split('/').some((part) => !part || part.startsWith('.') || part.toLowerCase().endsWith('.lock'));
  if (invalid) throw invalidInput('branch 不是安全、有效的 Git 分支名。');
}

function validatePath(path: string, label: string): void {
  const invalid =
    !path ||
    path.startsWith('/') ||
    path.endsWith('/') ||
    path.includes('\\') ||
    /^[A-Za-z]:\//.test(path) ||
    /[\x00-\x1f\x7f]/.test(path) ||
    path.split('/').some((part) => !part || part === '.' || part === '..');
  if (invalid) throw invalidInput(`${label} 必须是仓库内不含 . 或 .. 跳转的相对路径。`);
}

function encodeSegment(segment: string): string {
  try {
    return encodeURIComponent(segment);
  } catch {
    throw invalidInput('分支或文件路径包含无法编码的 Unicode 字符。');
  }
}

/** 保留路径层级，但分别编码每一层，避免查询串或路径分隔符注入。 */
function encodePath(path: string): string {
  return path.split('/').map(encodeSegment).join('/');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function responseRecord(value: unknown, status: number): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new BlogPublishError('invalid-response', 'GitHub 返回了无法识别的数据结构。', status);
  }
  return value;
}

function responseString(value: unknown, status: number, field: string): string {
  if (typeof value !== 'string' || !value) {
    throw new BlogPublishError('invalid-response', `GitHub 返回数据缺少有效的 ${field}。`, status);
  }
  return value;
}

function isNonFastForward(payload: unknown): boolean {
  if (!isRecord(payload) || typeof payload.message !== 'string') return false;
  return /non[- ]fast[- ]forward|not a fast forward/i.test(payload.message);
}

function apiError(status: number, payload: unknown, updatingRef: boolean): BlogPublishError {
  if (status === 401) {
    return new BlogPublishError(
      'unauthorized',
      'GitHub 身份验证失败（401），请检查 fine-grained PAT 是否有效及是否适用于该仓库。',
      status,
    );
  }
  if (status === 403) {
    return new BlogPublishError(
      'forbidden',
      'GitHub 拒绝访问（403），请检查 Token 的 Contents 读写权限、仓库范围或访问限制。',
      status,
    );
  }
  if (status === 404) {
    return new BlogPublishError(
      'not-found',
      '未找到 GitHub 仓库、分支或对象（404），也可能是 Token 无权访问该资源。',
      status,
    );
  }
  if (status === 429) {
    return new BlogPublishError('rate-limited', 'GitHub API 请求过于频繁（429），请稍后手动重试。', status);
  }
  if (status === 409 || (status === 422 && updatingRef && isNonFastForward(payload))) {
    return new BlogPublishError(
      'remote-conflict',
      '远端分支已前进，GitHub 拒绝了 non-fast-forward 更新；请重新获取远端状态后重试，客户端不会自动强推。',
      status,
    );
  }
  if (status === 422) {
    return new BlogPublishError(
      'validation-failed',
      'GitHub 无法校验请求（422），请检查文件路径、提交参数和仓库状态。',
      status,
    );
  }
  return new BlogPublishError('http-error', `GitHub 请求失败（HTTP ${status}），请稍后重试。`, status);
}

async function requestGitHub(
  fetchImpl: typeof fetch,
  token: string,
  method: string,
  url: string,
  body?: unknown,
  options: { allowNotFound?: boolean; updatingRef?: boolean } = {},
): Promise<GitHubResponse | null> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
  };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetchImpl(url, init);
  } catch {
    throw new BlogPublishError('network-error', '无法连接 GitHub，请检查网络、CORS 或浏览器扩展后重试。');
  }

  if (response.status === 404 && options.allowNotFound) return null;

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) throw apiError(response.status, undefined, options.updatingRef === true);
    throw new BlogPublishError('invalid-response', 'GitHub 返回的不是有效 JSON 数据。', response.status);
  }

  if (!response.ok) throw apiError(response.status, payload, options.updatingRef === true);
  return { payload, status: response.status };
}

function bytesToBase64(bytes: Uint8Array): string {
  // 不使用 String.fromCharCode(...bytes)，避免大二进制文件造成参数栈溢出。
  let binary = '';
  const chunkSize = 32 * 1024;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    let chunk = '';
    for (let index = offset; index < end; index += 1) chunk += String.fromCharCode(bytes[index]);
    binary += chunk;
  }
  return btoa(binary);
}

async function contentToBase64(content: string | Blob): Promise<string> {
  if (typeof content === 'string') return bytesToBase64(new TextEncoder().encode(content));
  if (!content || typeof content.arrayBuffer !== 'function') {
    throw invalidInput('文件内容必须是 UTF-8 文本字符串或 Blob。');
  }
  return bytesToBase64(new Uint8Array(await content.arrayBuffer()));
}

/**
 * 将文章及其资源作为一个 Git 提交发布，最后仅以 force:false 更新分支引用。
 * 冲突、限流及网络错误均不自动重试；只有引用更新成功才会返回结果。
 */
export async function publishGitHubBlog(options: PublishBlogOptions): Promise<PublishBlogResult> {
  const { repository, branch } = options.target;
  validateRepository(repository);
  validateBranch(branch);
  validatePath(options.postPath, 'postPath');
  if (!options.token.trim()) throw invalidInput('token 不能为空。');
  if (!options.commitMessage.trim()) throw invalidInput('commitMessage 不能为空。');
  if (options.previousRemoteSha !== undefined && !options.previousRemoteSha) {
    throw invalidInput('previousRemoteSha 提供时不能为空字符串。');
  }
  if (!Array.isArray(options.files)) throw invalidInput('files 必须是文件数组。');

  const paths = new Set<string>();
  for (const file of options.files) {
    validatePath(file.path, '文件路径');
    if (paths.has(file.path)) throw invalidInput(`files 中存在重复路径：${file.path}`);
    paths.add(file.path);
    if (typeof file.content !== 'string' && (!file.content || typeof file.content.arrayBuffer !== 'function')) {
      throw invalidInput(`文件 ${file.path} 的内容必须是字符串或 Blob。`);
    }
  }
  const postFileIndex = options.files.findIndex((file) => file.path === options.postPath);
  if (postFileIndex < 0) throw invalidInput('files 必须包含 path 与 postPath 完全相同的文本文件。');

  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const repositoryPath = repository.split('/').map(encodeSegment).join('/');
  const repositoryApi = `${GITHUB_API_ROOT}/repos/${repositoryPath}`;
  const branchPath = encodePath(branch);

  const branchResponse = await requestGitHub(
    fetchImpl,
    options.token,
    'GET',
    `${repositoryApi}/branches/${branchPath}`,
  );
  const branchData = responseRecord(branchResponse!.payload, branchResponse!.status);
  const headCommitData = responseRecord(branchData.commit, branchResponse!.status);
  const headCommitSha = responseString(headCommitData.sha, branchResponse!.status, '最新 commit sha');

  const baseCommitResponse = await requestGitHub(
    fetchImpl,
    options.token,
    'GET',
    `${repositoryApi}/git/commits/${encodeSegment(headCommitSha)}`,
  );
  const baseCommitData = responseRecord(baseCommitResponse!.payload, baseCommitResponse!.status);
  const baseTreeData = responseRecord(baseCommitData.tree, baseCommitResponse!.status);
  const baseTreeSha = responseString(baseTreeData.sha, baseCommitResponse!.status, 'base tree sha');

  const existingPostResponse = await requestGitHub(
    fetchImpl,
    options.token,
    'GET',
    `${repositoryApi}/contents/${encodePath(options.postPath)}?ref=${encodeSegment(branch)}`,
    undefined,
    { allowNotFound: true },
  );
  let existingPostSha: string | null = null;
  if (existingPostResponse !== null) {
    const existingPost = responseRecord(existingPostResponse.payload, existingPostResponse.status);
    existingPostSha = responseString(existingPost.sha, existingPostResponse.status, '远端文章 sha');
  }

  if (existingPostSha !== null && options.allowOverwrite !== true) {
    if (options.previousRemoteSha === undefined) {
      throw new BlogPublishError(
        'path-exists',
        '远端已存在该文章。请先提供 previousRemoteSha；明确覆盖时可设置 allowOverwrite。',
        409,
      );
    }
    if (options.previousRemoteSha !== existingPostSha) {
      throw new BlogPublishError(
        'remote-changed',
        '远端文章已被修改，与 previousRemoteSha 不一致。请重新加载；明确覆盖时可设置 allowOverwrite。',
        409,
      );
    }
  }

  const blobShas: string[] = [];
  for (const file of options.files) {
    const blobResponse = await requestGitHub(fetchImpl, options.token, 'POST', `${repositoryApi}/git/blobs`, {
      content: await contentToBase64(file.content),
      encoding: 'base64',
    });
    const blobData = responseRecord(blobResponse!.payload, blobResponse!.status);
    blobShas.push(responseString(blobData.sha, blobResponse!.status, 'blob sha'));
  }
  const remotePostSha = blobShas[postFileIndex];

  const treeResponse = await requestGitHub(fetchImpl, options.token, 'POST', `${repositoryApi}/git/trees`, {
    base_tree: baseTreeSha,
    tree: options.files.map((file, index) => ({
      path: file.path,
      mode: '100644',
      type: 'blob',
      sha: blobShas[index],
    })),
  });
  const treeData = responseRecord(treeResponse!.payload, treeResponse!.status);
  const treeSha = responseString(treeData.sha, treeResponse!.status, '新 tree sha');

  const commitResponse = await requestGitHub(fetchImpl, options.token, 'POST', `${repositoryApi}/git/commits`, {
    message: options.commitMessage,
    tree: treeSha,
    parents: [headCommitSha],
  });
  const commitData = responseRecord(commitResponse!.payload, commitResponse!.status);
  const commitSha = responseString(commitData.sha, commitResponse!.status, '新 commit sha');

  await requestGitHub(
    fetchImpl,
    options.token,
    'PATCH',
    `${repositoryApi}/git/refs/heads/${branchPath}`,
    { sha: commitSha, force: false },
    { updatingRef: true },
  );

  const commitUrl =
    typeof commitData.html_url === 'string' && commitData.html_url
      ? commitData.html_url
      : `https://github.com/${repositoryPath}/commit/${encodeSegment(commitSha)}`;
  return {
    commitSha,
    commitUrl,
    remotePostSha,
    treeSha,
    repository,
    branch,
    postPath: options.postPath,
  };
}
