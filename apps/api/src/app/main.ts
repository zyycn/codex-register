import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module";
import { configureApp, configureTakeoverProxy } from "./http/app.setup";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    cors: true,
  });

  configureApp(app);
  configureTakeoverProxy(app);

  const port = 1455;
  const host = "0.0.0.0";

  await app.listen(port, host);
}

bootstrap().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exitCode = 1;
});
