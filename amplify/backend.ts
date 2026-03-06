import { defineBackend } from "@aws-amplify/backend";
import { Stack } from "aws-cdk-lib";
import {
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
} from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Policy, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { auth } from "./auth/resource";
import { data } from "./data/resource";
import { storage } from "./storage/resource";
import { introductionGenerator } from "./functions/introduction-generator/resource";

const backend = defineBackend({
  auth,
  data,
  storage,
  introductionGenerator,
});

const apiStack = backend.createStack("introduction-api-stack");

const userPoolAuthorizer = new HttpUserPoolAuthorizer(
  "userPoolAuth",
  backend.auth.resources.userPool,
  {
    userPoolClients: [backend.auth.resources.userPoolClient],
  }
);

const httpLambdaIntegration = new HttpLambdaIntegration(
  "IntroductionLambdaIntegration",
  backend.introductionGenerator.resources.lambda
);

const httpApi = new HttpApi(apiStack, "IntroductionHttpApi", {
  apiName: "IntroductionApi",
  corsPreflight: {
    allowMethods: [CorsHttpMethod.OPTIONS, CorsHttpMethod.POST],
    allowOrigins: ["*"],
    allowHeaders: ["*"],
  },
  createDefaultStage: true,
});

httpApi.addRoutes({
  path: "/introduction",
  methods: [HttpMethod.POST],
  integration: httpLambdaIntegration,
  authorizer: userPoolAuthorizer,
});

httpApi.addRoutes({
  path: "/introduction",
  methods: [HttpMethod.OPTIONS],
  integration: httpLambdaIntegration,
});

const apiPolicy = new Policy(apiStack, "IntroductionApiPolicy", {
  statements: [
    new PolicyStatement({
      actions: ["execute-api:Invoke"],
      resources: [
        httpApi.arnForExecuteApi("*", "/introduction", HttpMethod.POST),
        httpApi.arnForExecuteApi("*", "/introduction", HttpMethod.OPTIONS),
      ],
    }),
  ],
});

backend.auth.resources.authenticatedUserIamRole.attachInlinePolicy(apiPolicy);

backend.addOutput({
  custom: {
    API: {
      IntroductionApi: {
        endpoint: httpApi.url,
        region: Stack.of(httpApi).region,
        apiName: httpApi.httpApiName,
      },
    },
  },
});

