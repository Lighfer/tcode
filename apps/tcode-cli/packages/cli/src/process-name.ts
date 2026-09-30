export const CLI_COMMAND_NAME = "tcode";
export const CLI_PROCESS_NAME = "tcode-cli";

interface ProcessTitleTarget {
  title: string;
}

export const setCliProcessTitle = (
  target: ProcessTitleTarget = process,
): void => {
  target.title = CLI_PROCESS_NAME;
};
