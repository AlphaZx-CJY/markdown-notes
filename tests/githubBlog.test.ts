import { describe, expect, it, vi, type Mock } from 'vitest';
import {
  BlogPublishError,
  publishGitHubBlog,
  type PublishBlogOptions,
} from '../src/lib/githubBlog';

const API = 'https://api.github.com/repos/octo/blog';
const COMMIT_URL = 'https://github.com/octo/blog/commit/new-commit-sha';

type FetchMock = Mock<typeof fetch>;

function jsonResponse(status: number, payload: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function successfulResponses(
  { existingPostSha = null, blobShas = ['new-post-sha'] }: { existingPostSha?: string | null; blobShas?: string[] } = {},
): Response[] {
  return [
    jsonResponse(200, { commit: { sha: 'head-commit-sha' } }),
    jsonResponse(200, { tree: { sha: 'base-tree-sha' } }),
    existingPostSha === null
      ? jsonResponse(404, { message: 'Not Found' })
      : jsonResponse(200, { type: 'file', sha: existingPostSha }),
    ...blobShas.map((sha) => jsonResponse(201, { sha })),
    jsonResponse(201, { sha: 'new-tree-sha' }),
    jsonResponse(201, { sha: 'new-commit-sha', html_url: COMMIT_URL }),
    jsonResponse(200, { ref: 'refs/heads/main', object: { sha: 'new-commit-sha' } }),
  ];
}

function queueResponses(fetchMock: FetchMock, responses: Response[]): void {
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
}

function makeOptions(fetchImpl: typeof fetch, overrides: Partial<PublishBlogOptions> = {}): PublishBlogOptions {
  return {
    target: { repository: 'octo/blog', branch: 'main' },
    token: 'secret-test-token',
    postPath: 'posts/hello.md',
    files: [{ path: 'posts/hello.md', content: '# Hello' }],
    commitMessage: 'Publish hello',
    ...overrides,
    fetchImpl,
  };
}

async function getPublishError(promise: Promise<unknown>): Promise<BlogPublishError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BlogPublishError);
    return error as BlogPublishError;
  }
  throw new Error('预期发布失败，但发布函数成功返回了。');
}

function urlAt(fetchMock: FetchMock, index: number): string {
  return String(fetchMock.mock.calls[index][0]);
}

function initAt(fetchMock: FetchMock, index: number): RequestInit | undefined {
  return fetchMock.mock.calls[index][1];
}

function bodyAt(fetchMock: FetchMock, index: number): unknown {
  return JSON.parse(String(initAt(fetchMock, index)?.body));
}

describe('GitHub 博客发布', () => {
  it('创建文章时按顺序生成 blobs、tree、commit，并以 force:false 更新 ref', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(
      fetchMock,
      successfulResponses({ blobShas: ['new-post-sha', 'new-image-sha'] }),
    );
    const files = [
      { path: 'posts/hello.md', content: '# Hello' },
      { path: 'images/posts/hello/cover.png', content: 'image-bytes' },
    ];

    const result = await publishGitHubBlog(makeOptions(fetchMock, { files }));

    expect(fetchMock.mock.calls.map(([input, init]) => `${init?.method} ${String(input)}`)).toEqual([
      `GET ${API}/branches/main`,
      `GET ${API}/git/commits/head-commit-sha`,
      `GET ${API}/contents/posts/hello.md?ref=main`,
      `POST ${API}/git/blobs`,
      `POST ${API}/git/blobs`,
      `POST ${API}/git/trees`,
      `POST ${API}/git/commits`,
      `PATCH ${API}/git/refs/heads/main`,
    ]);
    expect(bodyAt(fetchMock, 5)).toEqual({
      base_tree: 'base-tree-sha',
      tree: [
        { path: 'posts/hello.md', mode: '100644', type: 'blob', sha: 'new-post-sha' },
        { path: 'images/posts/hello/cover.png', mode: '100644', type: 'blob', sha: 'new-image-sha' },
      ],
    });
    expect(bodyAt(fetchMock, 6)).toEqual({
      message: 'Publish hello',
      tree: 'new-tree-sha',
      parents: ['head-commit-sha'],
    });
    expect(bodyAt(fetchMock, 7)).toEqual({ sha: 'new-commit-sha', force: false });
    expect(result).toEqual({
      commitSha: 'new-commit-sha',
      commitUrl: COMMIT_URL,
      remotePostSha: 'new-post-sha',
      treeSha: 'new-tree-sha',
      repository: 'octo/blog',
      branch: 'main',
      postPath: 'posts/hello.md',
    });
  });

  it('previousRemoteSha 与远端一致时允许更新，并返回新文章 blob sha', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(
      fetchMock,
      successfulResponses({ existingPostSha: 'old-post-sha', blobShas: ['updated-post-sha'] }),
    );

    const result = await publishGitHubBlog(makeOptions(fetchMock, { previousRemoteSha: 'old-post-sha' }));

    expect(result.remotePostSha).toBe('updated-post-sha');
    expect(result.commitSha).toBe('new-commit-sha');
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('远端文章已存在但未提供 previousRemoteSha 时抛 path-exists，且不创建 blob', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(fetchMock, successfulResponses({ existingPostSha: 'remote-post-sha' }).slice(0, 3));

    const error = await getPublishError(publishGitHubBlog(makeOptions(fetchMock)));

    expect(error).toMatchObject({ code: 'path-exists', status: 409 });
    expect(error.message).toContain('远端已存在');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
  });

  it('previousRemoteSha 与远端不一致时抛 remote-changed，且不创建 blob', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(fetchMock, successfulResponses({ existingPostSha: 'remote-new-sha' }).slice(0, 3));

    const error = await getPublishError(
      publishGitHubBlog(makeOptions(fetchMock, { previousRemoteSha: 'local-old-sha' })),
    );

    expect(error).toMatchObject({ code: 'remote-changed', status: 409 });
    expect(error.message).toContain('远端文章已被修改');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('allowOverwrite 明确允许覆盖 previousRemoteSha 不匹配的远端文章', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(
      fetchMock,
      successfulResponses({ existingPostSha: 'remote-new-sha', blobShas: ['overwrite-post-sha'] }),
    );

    const result = await publishGitHubBlog(
      makeOptions(fetchMock, { previousRemoteSha: 'local-old-sha', allowOverwrite: true }),
    );

    expect(result.remotePostSha).toBe('overwrite-post-sha');
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(bodyAt(fetchMock, 6)).toEqual({ sha: 'new-commit-sha', force: false });
  });

  it('non-fast-forward 转为 remote-conflict，不强推也不重试', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const responses = successfulResponses();
    responses[responses.length - 1] = jsonResponse(422, { message: 'Update is not a fast forward' });
    queueResponses(fetchMock, responses);

    const error = await getPublishError(publishGitHubBlog(makeOptions(fetchMock)));

    expect(error).toMatchObject({ code: 'remote-conflict', status: 422 });
    expect(error.message).toContain('non-fast-forward');
    expect(error.message).toContain('不会自动强推');
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1);
    expect(bodyAt(fetchMock, 6)).toEqual({ sha: 'new-commit-sha', force: false });
  });

  it('401 转为可读认证错误，响应中不暴露 Token', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { message: 'Bad credentials' }));

    const error = await getPublishError(publishGitHubBlog(makeOptions(fetchMock)));

    expect(error).toMatchObject({ code: 'unauthorized', status: 401 });
    expect(error.message).toContain('身份验证失败');
    expect(error.message).not.toContain('secret-test-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('429 转为限流错误且不自动重试', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(jsonResponse(429, { message: 'Too Many Requests' }));

    const error = await getPublishError(publishGitHubBlog(makeOptions(fetchMock)));

    expect(error).toMatchObject({ code: 'rate-limited', status: 429 });
    expect(error.message).toContain('稍后手动重试');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('Unicode 文本按 UTF-8、Blob 按 arrayBuffer 正确转 base64，并支持大二进制内容', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(
      fetchMock,
      successfulResponses({ blobShas: ['unicode-post-sha', 'binary-image-sha'] }),
    );
    const unicodeText = '# 你好，世界 🌍\n Café — naïve\n';
    const bytes = new Uint8Array(70_000);
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = index % 256;
    const files = [
      { path: 'posts/unicode.md', content: unicodeText },
      { path: 'images/posts/unicode/data.bin', content: new Blob([bytes.buffer]) },
    ];

    await publishGitHubBlog(
      makeOptions(fetchMock, { postPath: 'posts/unicode.md', files }),
    );

    expect(bodyAt(fetchMock, 3)).toEqual({
      content: Buffer.from(unicodeText, 'utf8').toString('base64'),
      encoding: 'base64',
    });
    expect(bodyAt(fetchMock, 4)).toEqual({
      content: Buffer.from(bytes).toString('base64'),
      encoding: 'base64',
    });
  });

  it('fetch 网络异常转为中文 network-error', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const error = await getPublishError(publishGitHubBlog(makeOptions(fetchMock)));

    expect(error).toMatchObject({ code: 'network-error', status: 0 });
    expect(error.message).toContain('无法连接 GitHub');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('安全编码含斜杠的分支和含 Unicode、空格、# 的文章路径', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    queueResponses(fetchMock, successfulResponses());
    const postPath = 'posts/你好 #1.md';

    await publishGitHubBlog(
      makeOptions(fetchMock, {
        target: { repository: 'octo/blog', branch: 'feature/publish' },
        postPath,
        files: [{ path: postPath, content: '正文' }],
      }),
    );

    expect(urlAt(fetchMock, 0)).toBe(`${API}/branches/feature/publish`);
    expect(urlAt(fetchMock, 2)).toBe(
      `${API}/contents/posts/%E4%BD%A0%E5%A5%BD%20%231.md?ref=feature%2Fpublish`,
    );
    expect(urlAt(fetchMock, 6)).toBe(`${API}/git/refs/heads/feature/publish`);
  });

  it('拒绝不安全的 repository、branch、路径和缺失文章文件，且不发起请求', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const invalidOptions = [
      makeOptions(fetchMock, { target: { repository: 'octo/blog/extra', branch: 'main' } }),
      makeOptions(fetchMock, { target: { repository: 'octo/blog', branch: 'feature/../main' } }),
      makeOptions(fetchMock, {
        postPath: '../secret.md',
        files: [{ path: '../secret.md', content: 'secret' }],
      }),
      makeOptions(fetchMock, { files: [{ path: 'images/posts/hello/a.png', content: 'image' }] }),
    ];

    for (const options of invalidOptions) {
      const error = await getPublishError(publishGitHubBlog(options));
      expect(error).toMatchObject({ code: 'invalid-input', status: 0 });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
