// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - types are provided by the Amplify backend build tooling
import { defineFunction } from "@aws-amplify/backend";

export const introductionGenerator = defineFunction({
  name: "introduction-generator",
});

