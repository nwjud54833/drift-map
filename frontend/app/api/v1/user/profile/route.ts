import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { BadRequestError, isAppError, ServiceUnavailableError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { saveUserOnboardingProfile } from "@/lib/server/services/user-service";

export const dynamic = "force-dynamic";

const MAX_PROFILE_BODY_BYTES = 4 * 1024;
const profileSchema = z.object({
  companySize: z.enum(["solo", "2-10", "11-50", "51-200", "201-1000", "1000+"]),
  primaryApiType: z.enum(["rest", "graphql", "grpc", "event-driven", "other"]),
  cicdTool: z.enum(["github-actions", "gitlab-ci", "circleci", "jenkins", "azure-devops", "other"]),
}).strict();

export const POST = withApiHandler(
  { route: "/api/v1/user/profile", enforceSameOrigin: true, requireJson: true },
  async (request) => {
    const authenticated = await requireAuthenticatedUser();
    if (!authenticated.ok) return authenticated.response;

    let body: unknown;
    try {
      body = await readJsonBody(request, MAX_PROFILE_BODY_BYTES);
    } catch (error) {
      if (error instanceof RangeError) {
        return NextResponse.json({ error: "Survey response is too large." }, { status: 413 });
      }
      throw new BadRequestError("Request must contain valid JSON.");
    }

    const parsed = profileSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestError("Choose a company size, API type, and CI/CD tool.");

    try {
      await saveUserOnboardingProfile(authenticated.userId, parsed.data);
      return NextResponse.json({ status: "saved" });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new ServiceUnavailableError("Your survey could not be saved. Please try again.");
    }
  },
);
