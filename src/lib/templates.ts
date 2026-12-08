export type NoteTemplateId = 'daily' | 'meeting' | 'reading' | 'task';

export interface NoteTemplate {
  title: string;
  content: string;
}

function localDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function getNoteTemplate(id: NoteTemplateId, now: Date = new Date()): NoteTemplate {
  const date = localDate(now);
  const time = localTime(now);
  const createdAt = `> 创建时间：${date} ${time}`;

  switch (id) {
    case 'daily': {
      const title = `${date} 日记`;
      return {
        title,
        content: [
          `# ${title}`,
          '',
          createdAt,
          '',
          '## 今日待办',
          '- [ ] 今天最重要的一件事',
          '- [ ] 需要完成的工作',
          '- [ ] 关心自己与身边的人',
          '',
          '## 记录',
          '- 时间：',
          '- 发生了什么：',
          '- 我的感受：',
          '',
          '## 回顾',
          '| 项目 | 记录 |',
          '| --- | --- |',
          '| 今日收获 |  |',
          '| 可以改进 |  |',
          '| 明日计划 |  |',
        ].join('\n'),
      };
    }
    case 'meeting': {
      const title = `${date} 会议记录`;
      return {
        title,
        content: [
          `# ${title}`,
          '',
          createdAt,
          '',
          '## 主题',
          '',
          '## 参会人',
          '- ',
          '',
          '## 议题',
          '| 时间 | 议题 | 讨论与结论 |',
          '| --- | --- | --- |',
          '|  |  |  |',
          '',
          '## 行动项',
          '- [ ] 事项：｜负责人：｜截止时间：',
          '- [ ] 事项：｜负责人：｜截止时间：',
        ].join('\n'),
      };
    }
    case 'reading': {
      const title = `${date} 阅读笔记`;
      return {
        title,
        content: [
          `# ${title}`,
          '',
          createdAt,
          '',
          '## 书名',
          '《》',
          '',
          '## 作者',
          '',
          '## 进度',
          '| 项目 | 记录 |',
          '| --- | --- |',
          '| 当前章节 |  |',
          '| 完成比例 | 0% |',
          '',
          '- [ ] 写下下一次阅读目标',
          '',
          '## 摘录',
          '> 页码：',
          '> 原文：',
          '',
          '## 思考',
          '### 我的理解',
          '',
          '### 可以应用在哪里',
          '- ',
        ].join('\n'),
      };
    }
    case 'task': {
      const title = `${date} 任务清单`;
      return {
        title,
        content: [
          `# ${title}`,
          '',
          createdAt,
          '',
          '## 优先级',
          '| 优先级 | 判断标准 |',
          '| --- | --- |',
          '| 高 | 今天必须完成 |',
          '| 中 | 近期需要完成 |',
          '| 低 | 有余力时处理 |',
          '',
          '## 待办',
          '- [ ] 高：',
          '- [ ] 中：',
          '- [ ] 低：',
          '',
          '## 等待',
          '- [ ] 等待事项：｜相关人员：｜跟进时间：',
          '',
          '## 备注',
          '- ',
        ].join('\n'),
      };
    }
    default:
      throw new Error(`未知模板：${String(id)}`);
  }
}
