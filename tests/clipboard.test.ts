import { describe, expect, it, vi } from 'vitest';
import { copyText } from '../src/lib/clipboard';

describe('复制完整 Markdown', () => {
  it('优先使用异步剪贴板', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await copyText('# 全部内容');
    expect(writeText).toHaveBeenCalledWith('# 全部内容');
  });

  it('异步剪贴板失败时使用兼容回退', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    document.execCommand = vi.fn().mockReturnValue(true);
    await expect(copyText('fallback')).resolves.toBeUndefined();
    expect(document.execCommand).toHaveBeenCalledWith('copy');
  });

  it('所有方式失败时明确报错', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    document.execCommand = vi.fn().mockReturnValue(false);
    await expect(copyText('failure')).rejects.toThrow('剪贴板');
  });
});
