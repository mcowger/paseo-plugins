import { execFile, spawn } from "node:child_process";

export function defineSettings<T>(definition: T): T {
  return definition;
}

export function spawnProcess(command: string, args: string[], options: Record<string, unknown>) {
  return spawn(command, args, options);
}

export function terminateProcess(
  child: { kill(signal?: NodeJS.Signals): boolean },
  signal?: NodeJS.Signals,
) {
  child.kill(signal);
  return Promise.resolve();
}

export function execCommand(
  command: string,
  args: string[],
  options: Record<string, unknown> = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { ...options, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stdout, stderr }));
      else resolve({ stdout, stderr });
    });
  });
}

export function defineRpc<T>(definition: T): T {
  return definition;
}
