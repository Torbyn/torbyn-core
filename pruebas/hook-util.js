'use strict';
// PreSkillShellCommand tal como lo manda Claude Code 2.1.356.
const skillReal = (command, extra = {}) => ({
  hook_event_name: 'PreSkillShellCommand', session_id: 'sesion-prueba', tool_name: 'Bash', tool_input: { command },
  tool_use_id: 'toolu_01Senuelo:preamble-0', command_name: 'senuelo', command_source: 'projectSettings', invoked_by: 'user',
  ...extra,
});

module.exports = { skillReal };
