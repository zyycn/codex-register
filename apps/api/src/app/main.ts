import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module";
import { configureApp, configureTakeoverProxy } from "./http/app.setup";
import { JobWorkerService } from "../registration/jobs/job-worker.service";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    cors: true,
  });

  try {
    configureApp(app);
    configureTakeoverProxy(app);

    const port = 1455;
    const host = "0.0.0.0";

    await app.listen(port, host);
    app.get(JobWorkerService).start();
  } catch (error) {
    try {
      await app.close();
    } catch (closeError) {
      // eslint-disable-next-line no-console
      console.error("Failed to close API after startup error", closeError);
    }
    throw error;
  }
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
