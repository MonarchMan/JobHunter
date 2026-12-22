import { readPromptMarkdown } from '@jobhunter/common/agent';

/** 招聘邮件分类规则只随业务包发布，邮件内容不参与提示词装配。 */
export const recruitmentMailPrompt = readPromptMarkdown(import.meta.url, 'recruitment-mail.md');
