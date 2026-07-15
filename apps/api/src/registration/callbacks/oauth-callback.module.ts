import { Module } from "@nestjs/common";

import { OpenAiOAuthCallbackController } from "./openai-oauth-callback.controller";

@Module({
  controllers: [OpenAiOAuthCallbackController],
})
export class OAuthCallbackModule {}
