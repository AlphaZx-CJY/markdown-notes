import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getNoteTemplate, type NoteTemplateId } from '../src/lib/templates';

const templateIds: NoteTemplateId[] = ['daily', 'meeting', 'reading', 'task'];
const localNow = new Date(2026, 11, 8, 16, 7, 9);
const date = '2026-12-08';
const time = '16:07';

describe('笔记模板', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localNow);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(templateIds)('%s 使用真实的当前本地日期和时间', (id) => {
    const template = getNoteTemplate(id);
    expect(template.title).toContain(date);
    expect(template.content).toContain(`> 创建时间：${date} ${time}`);
  });

  it.each(templateIds)('%s 提供 Markdown 表格和复选任务', (id) => {
    const { content } = getNoteTemplate(id, localNow);
    expect(content).toMatch(/^# /m);
    expect(content).toMatch(/^\| ---/m);
    expect(content).toMatch(/^- \[ \] /m);
  });

  it('日记包含今日待办、记录和回顾', () => {
    const { content } = getNoteTemplate('daily');
    expect(content).toContain('## 今日待办');
    expect(content).toContain('## 记录');
    expect(content).toContain('## 回顾');
    expect(content).toContain('| 今日收获 |');
  });

  it('会议模板包含主题、参会人、议题和行动项', () => {
    const { content } = getNoteTemplate('meeting');
    expect(content).toContain('## 主题');
    expect(content).toContain('## 参会人');
    expect(content).toContain('## 议题');
    expect(content).toContain('## 行动项');
    expect(content).toContain('| 时间 | 议题 | 讨论与结论 |');
    expect(content).toContain('- [ ] 事项：｜负责人：｜截止时间：');
  });

  it('阅读模板包含书名、作者、进度、摘录和思考', () => {
    const { content } = getNoteTemplate('reading');
    expect(content).toContain('## 书名');
    expect(content).toContain('## 作者');
    expect(content).toContain('## 进度');
    expect(content).toContain('## 摘录');
    expect(content).toContain('## 思考');
    expect(content).toContain('| 完成比例 | 0% |');
  });

  it('任务模板包含优先级、待办、等待和备注', () => {
    const { content } = getNoteTemplate('task');
    expect(content).toContain('## 优先级');
    expect(content).toContain('## 待办');
    expect(content).toContain('## 等待');
    expect(content).toContain('## 备注');
    expect(content).toContain('- [ ] 高：');
    expect(content).toContain('- [ ] 等待事项：');
  });

  it('未知模板 ID 会抛出明确错误', () => {
    expect(() => getNoteTemplate('unknown' as never, localNow)).toThrow('未知模板：unknown');
  });
});
