import { isUnderPath, samePath } from "@exegol/shared";
import { TRPCError } from "@trpc/server";
import type Database from "libsql";
import { z } from "zod";
import { listProjects } from "../../db/queries";
import { approveRepoCommands, repoCommandsReview } from "../../security/repo-commands";
import { publicProcedure, router } from "../trpc";

/** Only a project's folder or one inside it: the review reads files from it */
function projectFolder(db: Database.Database, folder: string) {
  const project = listProjects(db).find(
    (p) => samePath(folder, p.path) || isUnderPath(folder, p.path),
  );
  if (!project) throw new TRPCError({ code: "NOT_FOUND", message: "Not a project folder" });
  return { folder, projectName: project.name };
}

const folderInput = z.object({ folder: z.string().min(1).max(4096) });

/** T200.1: the commands a repo's own Exegol files define, reviewed once per exact set */
export const repoCommandsRouter = router({
  review: publicProcedure.input(folderInput).query(({ ctx, input }) => {
    const { folder, projectName } = projectFolder(ctx.db, input.folder);
    return { projectName, ...repoCommandsReview(ctx.db, folder) };
  }),

  approve: publicProcedure
    .input(folderInput.extend({ digest: z.string().length(64) }))
    .mutation(({ ctx, input }) => {
      const { folder } = projectFolder(ctx.db, input.folder);
      if (!approveRepoCommands(ctx.db, folder, input.digest)) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "The files changed since you opened them: review them again",
        });
      }
      return true;
    }),
});
