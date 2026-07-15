export type AutomationStepResult = {
  name: string;
  skipped: boolean;
};

export async function runAutomationStep<T>(
  stepResults: AutomationStepResult[],
  name: string,
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const result = await execute();
    stepResults.push({ name, skipped: false });
    return result;
  } catch (error) {
    stepResults.push({ name, skipped: false });
    throw error;
  }
}
