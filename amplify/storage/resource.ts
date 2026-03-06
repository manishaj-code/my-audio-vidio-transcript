// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - types are provided by the Amplify backend build tooling
import { defineStorage } from "@aws-amplify/backend";
import { introductionGenerator } from "../functions/introduction-generator/resource";

export const storage = defineStorage({
  name: "introductionMedia",
  access: (allow) => ({
    "introductions/*": [
      allow.authenticated.to(["read", "write"]),
      allow.resource(introductionGenerator).to(["read", "write", "delete"]),
    ],
  }),
});

