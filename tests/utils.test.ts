import { describe, expect, it } from 'vitest';
import { safeFileName } from '../src/lib/utils';

describe('Windows 文件名兼容', () => {
  it('替换非法字符、尾随点和设备保留名', () => {
    expect(safeFileName('a:b?.png')).toBe('a_b_.png');
    expect(safeFileName('notes. ')).toBe('notes');
    expect(safeFileName('CON.png')).toBe('_CON.png');
    expect(safeFileName('COM1')).toBe('_COM1');
    expect(safeFileName('normal-file.md')).toBe('normal-file.md');
  });
});
