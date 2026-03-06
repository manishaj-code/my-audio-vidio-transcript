import type { APIGatewayProxyHandlerV2 } from "aws-lambda";
import { PollyClient, SynthesizeSpeechCommand } from "@aws-sdk/client-polly";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { env } from "$amplify/env/introduction-generator";

const pollyClient = new PollyClient({});
const s3Client = new S3Client({});

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  try {
    if (!event.body) {
      return createResponse(400, { message: "Missing request body" });
    }

    const parsed = JSON.parse(event.body) as {
      script?: string;
      imageKey?: string;
      userId?: string;
    };

    if (!parsed.script || !parsed.imageKey) {
      return createResponse(400, {
        message: "Both 'script' and 'imageKey' are required",
      });
    }

    const bucketName = env.INTRODUCTIONMEDIA_BUCKET_NAME;

    const introductionId = randomUUID();
    const audioKey = `introductions/${introductionId}/audio.mp3`;
    const metadataKey = `introductions/${introductionId}/metadata.json`;
    const videoKey = `introductions/${introductionId}/video.mp4`;

    const synthCommand = new SynthesizeSpeechCommand({
      OutputFormat: "mp3",
      VoiceId: "Joanna",
      Text: parsed.script,
    });

    const synthResponse = await pollyClient.send(synthCommand);

    if (!synthResponse.AudioStream) {
      return createResponse(500, { message: "Failed to synthesize audio" });
    }

    const audioBytes = await streamToBuffer(synthResponse.AudioStream as any);

    await s3Client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: audioKey,
        Body: audioBytes,
        ContentType: "audio/mpeg",
      })
    );

    const metadata = {
      id: introductionId,
      userId: parsed.userId ?? null,
      script: parsed.script,
      imageKey: parsed.imageKey,
      audioKey,
      videoKey,
      createdAt: new Date().toISOString(),
    };

    await s3Client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: metadataKey,
        Body: JSON.stringify(metadata),
        ContentType: "application/json",
      })
    );

    let videoTalkId: string | null = null;
    let videoTriggerError: string | null = null;

    try {
      const didAuthHeader = process.env.DID_API_AUTH_HEADER;
      if (!didAuthHeader) {
        throw new Error(
          "DID_API_AUTH_HEADER environment variable is not set for lipsync provider."
        );
      }

      const imageUrl = await getSignedUrl(
        s3Client,
        new GetObjectCommand({
          Bucket: bucketName,
          Key: parsed.imageKey,
        }),
        { expiresIn: 60 * 60 }
      );

      const audioUrl = await getSignedUrl(
        s3Client,
        new GetObjectCommand({
          Bucket: bucketName,
          Key: audioKey,
        }),
        { expiresIn: 60 * 60 }
      );

      const resultUrl = await getSignedUrl(
        s3Client,
        new PutObjectCommand({
          Bucket: bucketName,
          Key: videoKey,
          ContentType: "video/mp4",
        }),
        { expiresIn: 60 * 60 }
      );

      const fetchFn: any = (globalThis as any).fetch;
      if (!fetchFn) {
        throw new Error("Fetch is not available in the Lambda runtime.");
      }

      const didResponse = await fetchFn("https://api.d-id.com/talks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: didAuthHeader,
        },
        body: JSON.stringify({
          source_url: imageUrl,
          script: {
            type: "audio",
            audio_url: audioUrl,
          },
          result_url: resultUrl,
        }),
      });

      if (!didResponse.ok) {
        const text = await didResponse.text();
        throw new Error(
          `D-ID API responded with status ${didResponse.status}: ${text}`
        );
      }

      const didPayload = (await didResponse.json()) as {
        id?: string;
      };
      videoTalkId = didPayload.id ?? null;
    } catch (videoError) {
      console.error("Error while triggering lipsync video:", videoError);
      videoTriggerError =
        videoError instanceof Error ? videoError.message : "Unknown error";
    }

    return createResponse(200, {
      message:
        "Introduction created. Audio, metadata, and (if configured) lipsync video stored in S3.",
      introductionId,
      audioKey,
      metadataKey,
      videoKey,
      videoProvider: "d-id",
      videoTalkId,
      videoTriggerError,
      bucket: bucketName,
    });
  } catch (error) {
    console.error("Error generating introduction", error);
    return createResponse(500, { message: "Internal server error" });
  }
};

function createResponse(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "OPTIONS,POST",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

async function streamToBuffer(stream: AsyncIterable<Uint8Array> | Buffer) {
  if (Buffer.isBuffer(stream)) {
    return stream;
  }

  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

