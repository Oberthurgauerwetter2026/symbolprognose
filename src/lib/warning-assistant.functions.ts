import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
export const getWarningContext = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ password: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data }) => {
    const { assertAdmin } = await import('./warnings.server');
    assertAdmin(data.password);
    const { readWarningContext } = await import('./warning-assistant.server');
    return readWarningContext();
  });
