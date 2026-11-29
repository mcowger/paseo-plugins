import { execFile } from "node:child_process";

interface ExecOptions {
  cwd?: string;
  signal?: AbortSignal;
  maxBuffer?: number;
}

/** Real subprocess execution so tests exercise git and wt directly. */
export function execCommand(
  command: string,
  args: string[],
  options: ExecOptions = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { ...options, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stdout, stderr }));
      else resolve({ stdout, stderr });
    });
  });
}

export function defineSettings<T>(definition: T): T {
  return definition;
}
