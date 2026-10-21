import type { ProjectDirectoryView } from "./contract.js";

/** 归档查询依据持久的项目 ID；项目改名和切主目录都不改变归属。 */
export function archivedProjectNames(view: ProjectDirectoryView): string[] {
  return view.snapshots.flatMap(({ tree }) =>
    tree.projects
      .filter((project) =>
        tree.tasks.some((task) => task.archived && task.projectId === project.id),
      )
      .map((project) => project.name),
  );
}
