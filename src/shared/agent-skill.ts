import skillMarkdown from '../../skill/ego-video-recorder/SKILL.md?raw';

export const EGO_VIDEO_SKILL_MD = skillMarkdown.trim();

export function buildAgentSkillInstallPrompt(): string {
  return [
    '请帮我安装以下 Agent Skill（名称：`ego-video-recorder`），将下面完整的 Markdown 内容原样保存为你的 Skill 文件（例如 `~/.agents/skills/ego-video-recorder/SKILL.md`），安装完成后告诉我已就绪，后续我让你用 ego-browser 录制 Web 演示视频时请按此 Skill 执行：',
    '',
    '````markdown',
    EGO_VIDEO_SKILL_MD,
    '````',
  ].join('\n');
}
