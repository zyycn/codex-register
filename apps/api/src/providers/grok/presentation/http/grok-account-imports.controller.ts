import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";

import { GrokAccountPoolService } from "../../application/grok-account-pool.service";
import type { GrokImportResult } from "../../domain/grok-account.types";

const MAX_ACCOUNTS_CLI_BYTES = 2 * 1024 * 1024;

type UploadedAccountsCliFile = {
  buffer?: Buffer;
  originalname?: string;
  size?: number;
};

@Controller("providers/grok/account-imports")
export class GrokAccountImportsController {
  constructor(private readonly accounts: GrokAccountPoolService) {}

  @Post("accounts-cli")
  @UseInterceptors(FileInterceptor("file", {
    limits: { fileSize: MAX_ACCOUNTS_CLI_BYTES, files: 1 },
  }))
  async importAccountsCli(
    @UploadedFile() file?: UploadedAccountsCliFile,
  ): Promise<GrokImportResult> {
    if (!file?.buffer) {
      throw new BadRequestException("请选择 accounts_cli.txt 文件");
    }
    if ((file.size ?? file.buffer.byteLength) > MAX_ACCOUNTS_CLI_BYTES) {
      throw new BadRequestException("accounts_cli.txt 不能超过 2 MiB");
    }
    const fileName = String(file.originalname || "accounts_cli.txt").trim();
    if (!/\.txt$/i.test(fileName)) {
      throw new BadRequestException("仅支持 .txt 格式");
    }
    return this.accounts.importAccountsCliText(
      file.buffer.toString("utf8"),
      fileName,
    );
  }
}
