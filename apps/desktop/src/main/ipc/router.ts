import { activitiesRouter } from "./procedures/activities";
import { agentRouter } from "./procedures/agents";
import { apiKeysRouter } from "./procedures/apikeys";
import { budgetsRouter } from "./procedures/budgets";
import { colabsRouter } from "./procedures/colabs";
import { commanderRouter } from "./procedures/commander";
import { diagnosticsRouter } from "./procedures/diagnostics";
import { dictationRouter } from "./procedures/dictation";
import { diffRouter } from "./procedures/diff";
import { diffCommentsRouter } from "./procedures/diff-comments";
import { doctorRouter } from "./procedures/doctor";
import { filesRouter } from "./procedures/files";
import { fsSearchRouter } from "./procedures/fs-search";
import { githubRouter } from "./procedures/github";
import { historyRouter } from "./procedures/history";
import { ideRouter } from "./procedures/ide";
import { inboxRouter } from "./procedures/inbox";
import { indexerRouter } from "./procedures/indexer";
import { mcpRouter } from "./procedures/mcp";
import { messagesRouter } from "./procedures/messages";
import { modelsRouter } from "./procedures/models";
import { notesRouter } from "./procedures/notes";
import { oplogRouter } from "./procedures/oplog";
import { pipelineRouter } from "./procedures/pipeline";
import { projectGroupsRouter } from "./procedures/project-groups";
import { projectRouter } from "./procedures/projects";
import { promptsRouter } from "./procedures/prompts";
import { qaTestRouter } from "./procedures/qa-tests";
import { queueRouter } from "./procedures/queue";
import { repoCommandsRouter } from "./procedures/repo-commands";
import { resourcesRouter } from "./procedures/resources";
import { schedulerRouter } from "./procedures/scheduler";
import { scoringRouter } from "./procedures/scoring";
import { scrollbackRouter } from "./procedures/scrollback";
import { searchRouter } from "./procedures/search";
import { settingsRouter } from "./procedures/settings";
import { sidecarRouter } from "./procedures/sidecar";
import { simulatorRouter } from "./procedures/simulator";
import { skillInstallerRouter } from "./procedures/skill-installer";
import { skillsRouter } from "./procedures/skills";
import { storageRouter } from "./procedures/storage";
import { terminalLinksRouter } from "./procedures/terminal-links";
import { tokenUsageRouter } from "./procedures/token-usage";
import { updatesRouter } from "./procedures/updates";
import { viewsRouter } from "./procedures/views";
import { router } from "./trpc";

export const appRouter = router({
  projects: projectRouter,
  repoCommands: repoCommandsRouter,
  agents: agentRouter,
  settings: settingsRouter,
  tokenUsage: tokenUsageRouter,
  resources: resourcesRouter,
  apiKeys: apiKeysRouter,
  scheduler: schedulerRouter,
  files: filesRouter,
  prompts: promptsRouter,
  diff: diffRouter,
  diffComments: diffCommentsRouter,
  scrollback: scrollbackRouter,
  scoring: scoringRouter,
  oplog: oplogRouter,
  pipeline: pipelineRouter,
  skills: skillsRouter,
  skillInstaller: skillInstallerRouter,
  mcp: mcpRouter,
  messages: messagesRouter,
  colabs: colabsRouter,
  notes: notesRouter,
  inbox: inboxRouter,
  commander: commanderRouter,
  queue: queueRouter,
  qaTests: qaTestRouter,
  activities: activitiesRouter,
  search: searchRouter,
  fsSearch: fsSearchRouter,
  github: githubRouter,
  indexer: indexerRouter,
  doctor: doctorRouter,
  diagnostics: diagnosticsRouter,
  budgets: budgetsRouter,
  history: historyRouter,
  projectGroups: projectGroupsRouter,
  updates: updatesRouter,
  terminalLinks: terminalLinksRouter,
  models: modelsRouter,
  dictation: dictationRouter,
  storage: storageRouter,
  views: viewsRouter,
  ide: ideRouter,
  sidecar: sidecarRouter,
  simulator: simulatorRouter,
});

export type AppRouter = typeof appRouter;
