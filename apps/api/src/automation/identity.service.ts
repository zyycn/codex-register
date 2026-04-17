import { Injectable } from "@nestjs/common";

import { generateIdentity } from "./identity.generator";

@Injectable()
export class IdentityService {
  generate() {
    return generateIdentity();
  }
}
