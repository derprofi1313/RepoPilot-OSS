import type { AgentEditStrategy } from '../types.js';

export function renderAgentStrategyBlocks(strategies: AgentEditStrategy[]): string {
  const sections: string[] = [];

  for (const strategy of strategies) {
    const lines = [`### ${strategy.taskType}`, ''];

    if (strategy.readFirst.length > 0) {
      lines.push('Read first:');
      for (const file of strategy.readFirst) {
        lines.push(`- \`${file}\``);
      }
      lines.push('');
    }

    if (strategy.guidance.length > 0) {
      lines.push('Guidance:');
      for (const item of strategy.guidance) {
        lines.push(`- ${item}`);
      }
      lines.push('');
    }

    if (strategy.validationCommands.length > 0) {
      lines.push('Validation:');
      for (const command of strategy.validationCommands) {
        lines.push(`- \`${command}\``);
      }
      lines.push('');
    }

    if (strategy.escalationTriggers.length > 0) {
      lines.push('Escalate when:');
      for (const trigger of strategy.escalationTriggers) {
        lines.push(`- ${trigger}`);
      }
      lines.push('');
    }

    sections.push(lines.join('\n').trimEnd());
  }

  return sections.join('\n\n').trimEnd();
}