"use client";

import { useState, type FormEvent } from "react";
import { checkEmail } from "@/lib/forms/email";
import { checkPersonName } from "@/lib/forms/name";
import { checkPhone } from "@/lib/forms/phone";
import styles from "./aurora.module.css";
import editorialStyles from "./nalanda-editorial.module.css";
import type {
  AdmissionsInquiryPayload,
  AdmissionsInquiryResult,
  PublicSchoolProfile,
} from "./types";

export interface AdmissionsInquirySectionProps {
  profile: PublicSchoolProfile;
  onSubmitInquiry?: (
    payload: AdmissionsInquiryPayload
  ) => Promise<AdmissionsInquiryResult | void>;
  enableLegacyEnquiryPost?: boolean;
  variant?: "standard" | "editorial";
}

const ADMISSION_STEPS = [
  {
    step: "01",
    title: "Submit Online Inquiry",
    description:
      "Share your child's details, target grade, and preferred guardian contact information.",
  },
  {
    step: "02",
    title: "Admissions Interaction",
    description:
      "The school admissions desk schedules an interaction and campus walkthrough as applicable.",
  },
  {
    step: "03",
    title: "Document Verification & Enrollment",
    description:
      "Complete eligibility document review and formal seat confirmation for the academic session.",
  },
] as const;

function normalizeIndianMobile(raw: string): string {
  const digitsOnly = raw.replace(/[\s\-()]/g, "");
  if (digitsOnly.startsWith("+91")) {
    return digitsOnly.slice(3);
  }
  if (digitsOnly.startsWith("91") && digitsOnly.length === 12) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.startsWith("0") && digitsOnly.length === 11) {
    return digitsOnly.slice(1);
  }
  return digitsOnly;
}

const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

export function AdmissionsInquirySection({
  profile,
  onSubmitInquiry,
  enableLegacyEnquiryPost = false,
  variant = "standard",
}: AdmissionsInquirySectionProps) {
  const [studentName, setStudentName] = useState("");
  const [targetClass, setTargetClass] = useState("");
  const [academicSession, setAcademicSession] = useState(profile.academicSession?.trim() || "");
  const [guardianName, setGuardianName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<AdmissionsInquiryResult | null>(null);

  const isEndpointWired = Boolean(onSubmitInquiry) || enableLegacyEnquiryPost;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !isEndpointWired) {
      return;
    }

    setErrorMsg(null);

    const trimmedStudent = studentName.trim();
    const trimmedClass = targetClass.trim();
    const trimmedGuardian = guardianName.trim();
    const normalizedPhone = normalizeIndianMobile(phone.trim());
    const trimmedEmail = email.trim();

    const studentCheck = checkPersonName(trimmedStudent);
    if (!studentCheck.ok) {
      setErrorMsg(`Student's name: ${studentCheck.error}`);
      return;
    }
    if (trimmedClass.length < 1) {
      setErrorMsg("Please specify the target class or grade applying for.");
      return;
    }
    const guardianCheck = checkPersonName(trimmedGuardian);
    if (!guardianCheck.ok) {
      setErrorMsg(`Parent or guardian's name: ${guardianCheck.error}`);
      return;
    }
    const phoneCheck = checkPhone(normalizedPhone, "IN");
    if (!INDIAN_MOBILE_REGEX.test(normalizedPhone) || !phoneCheck.ok) {
      setErrorMsg(phoneCheck.ok ? "Please enter a valid 10-digit Indian mobile number starting with 6–9." : phoneCheck.error);
      return;
    }
    const emailCheck = trimmedEmail ? checkEmail(trimmedEmail) : null;
    if (emailCheck && !emailCheck.ok) {
      setErrorMsg(`${emailCheck.error} Or leave the email blank.`);
      return;
    }

    const payload: AdmissionsInquiryPayload = {
      studentName: trimmedStudent,
      targetClass: trimmedClass,
      academicSession: academicSession.trim() || undefined,
      guardianName: trimmedGuardian,
      phone: normalizedPhone,
      email: trimmedEmail || undefined,
      message: message.trim() || undefined,
    };

    setSubmitting(true);
    try {
      if (onSubmitInquiry) {
        const result = await onSubmitInquiry(payload);
        setSubmittedResult(
          result ?? {
            message:
              "Your admission inquiry has been received. The admissions office will contact you shortly.",
            submitted: true,
          }
        );
      } else if (enableLegacyEnquiryPost) {
        const formData = new FormData();
        formData.set("parentName", payload.guardianName);
        formData.set("phone", payload.phone);
        formData.set("childName", payload.studentName);
        formData.set("classApplying", payload.targetClass);
        formData.set("website", "");

        const response = await fetch("/api/enquiry", {
          method: "POST",
          body: formData,
          redirect: "manual",
        });

        const redirectLocation = response.headers.get("location") ?? "";
        const isRedirectSuccess =
          response.type === "opaqueredirect" ||
          ((response.status === 303 || response.status === 302) &&
            !redirectLocation.includes("enquiry=invalid"));

        if (!response.ok && !isRedirectSuccess) {
          throw new Error(
            "Unable to register the inquiry right now. Please verify details or contact the school office."
          );
        }
        if (redirectLocation.includes("enquiry=invalid")) {
          throw new Error(
            "Please check the student name, guardian name, class, and 10-digit mobile number."
          );
        }

        setSubmittedResult({
          message:
            "Your admission inquiry has been submitted to the school admissions desk.",
          submitted: true,
        });
      }
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : "Something went wrong while submitting your inquiry. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForm() {
    setSubmittedResult(null);
    setErrorMsg(null);
    setStudentName("");
    setTargetClass("");
    setGuardianName("");
    setPhone("");
    setEmail("");
    setMessage("");
  }

  const hasContactDetails = Boolean(
    profile.phone?.trim() ||
      profile.email?.trim() ||
      profile.address?.trim() ||
      profile.admissionsOfficeHours?.trim()
  );

  return (
    <section
      id="admissions"
      aria-labelledby="public-admissions-heading"
      className={variant === "editorial" ? editorialStyles.editorialAdmissions : `${styles.heroBackdrop} relative py-16 sm:py-20 lg:py-24`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          {/* Left column: Process & verified contact coordinates */}
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5867D9]">
              Admissions Desk
            </p>
            <h2
              id="public-admissions-heading"
              className="mt-2.5 text-3xl font-bold tracking-tight text-[#202B45] sm:text-4xl"
            >
              Admissions Process &amp; Inquiry
            </h2>
            <p className="mt-3.5 text-base leading-relaxed text-[#64748B]">
              Prospective families can review the admissions stages below and submit an inquiry to
              connect with the admissions office at {profile.schoolName}.
            </p>

            <ol className="mt-7 space-y-3.5">
              {ADMISSION_STEPS.map((item) => (
                <li
                  key={item.step}
                  className="flex items-start gap-4 rounded-2xl border border-white/80 bg-white/75 p-4 backdrop-blur-md"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#29365F] text-xs font-bold text-white">
                    {item.step}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[#202B45]">{item.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      {item.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            {hasContactDetails && (
              <div className="mt-7 rounded-3xl border border-white/80 bg-white/80 p-5 backdrop-blur-md">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#29365F]">
                  Campus Admissions Office
                </h3>
                <dl className="mt-3.5 space-y-2.5 text-sm">
                  {profile.admissionsOfficeHours?.trim() && (
                    <div>
                      <dt className="text-xs font-medium text-[#64748B]">Office Hours</dt>
                      <dd className="font-semibold text-[#202B45]">
                        {profile.admissionsOfficeHours.trim()}
                      </dd>
                    </div>
                  )}
                  {profile.phone?.trim() && (
                    <div>
                      <dt className="text-xs font-medium text-[#64748B]">Phone</dt>
                      <dd className="font-semibold text-[#202B45]">{profile.phone.trim()}</dd>
                    </div>
                  )}
                  {profile.email?.trim() && (
                    <div>
                      <dt className="text-xs font-medium text-[#64748B]">Email</dt>
                      <dd className="font-semibold text-[#202B45] break-all">
                        {profile.email.trim()}
                      </dd>
                    </div>
                  )}
                  {profile.address?.trim() && (
                    <div>
                      <dt className="text-xs font-medium text-[#64748B]">Campus Address</dt>
                      <dd className="font-medium text-[#202B45]">{profile.address.trim()}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )}
          </div>

          {/* Right column: Solid white inquiry card */}
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-[#E7E9F2] bg-white p-6 shadow-xl shadow-[#29365F]/8 sm:p-8">
              {!isEndpointWired ? (
                <div className="space-y-4 py-4">
                  <div className="inline-flex items-center rounded-full border border-[#F3D77C]/70 bg-[#F3D77C]/35 px-3 py-1 text-xs font-semibold text-[#202B45]">
                    Online Inquiry Desk Unavailable
                  </div>
                  <h3 className="text-xl font-bold text-[#202B45]">
                    Direct Admissions Contact
                  </h3>
                  <p className="text-sm leading-relaxed text-[#64748B]">
                    Online admissions inquiry submission is not enabled for this campus preview.
                    Please contact the school admissions office directly using the verified phone
                    or email details provided.
                  </p>
                </div>
              ) : submittedResult ? (
                <div role="status" className="space-y-4 py-4">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#58C8C4]/60 bg-[#58C8C4]/25 px-3.5 py-1 text-xs font-semibold text-[#202B45]">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#29365F]" />
                    {submittedResult.submitted === false ? "Preview Only" : "Inquiry Received"}
                  </div>
                  <h3 className="text-2xl font-bold text-[#202B45]">
                    {submittedResult.submitted === false ? "No inquiry has been sent" : "Thank you for your inquiry"}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#64748B]">
                    {submittedResult.message?.trim() ||
                      `Your admission inquiry for ${profile.schoolName} has been recorded.`}
                  </p>
                  {submittedResult.referenceId?.trim() && (
                    <div className="rounded-2xl border border-[#E7E9F2] bg-[#F7F8FC] px-4 py-3">
                      <p className="text-xs font-medium text-[#64748B]">Reference ID</p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-[#202B45]">
                        {submittedResult.referenceId.trim()}
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleResetForm}
                    className="inline-flex items-center rounded-full border border-[#E7E9F2] bg-[#F7F8FC] px-5 py-2.5 text-sm font-semibold text-[#202B45] transition hover:bg-[#F2EEFF]"
                  >
                    Submit Another Inquiry
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-5">
                  <div className="border-b border-[#E7E9F2] pb-4">
                    <h3 className="text-xl font-bold text-[#202B45]">
                      Admission Inquiry Form
                    </h3>
                    <p className="mt-1 text-sm text-[#64748B]">
                      Fields marked with * are required so the admissions desk can follow up.
                    </p>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-[#F18D83]/70 bg-[#F18D83]/15 px-4 py-3 text-sm font-medium text-[#202B45]"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="inquiry-student-name"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Student Full Name *
                      </label>
                      <input
                        id="inquiry-student-name"
                        name="studentName"
                        type="text"
                        required
                        value={studentName}
                        onChange={(e) => setStudentName(e.target.value)}
                        placeholder="e.g. Aarav Sharma"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-target-class"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Target Class / Grade *
                      </label>
                      <input
                        id="inquiry-target-class"
                        name="targetClass"
                        type="text"
                        required
                        value={targetClass}
                        onChange={(e) => setTargetClass(e.target.value)}
                        placeholder="e.g. Nursery, Class I, Class IX"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-guardian-name"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Parent / Guardian Name *
                      </label>
                      <input
                        id="inquiry-guardian-name"
                        name="guardianName"
                        type="text"
                        required
                        value={guardianName}
                        onChange={(e) => setGuardianName(e.target.value)}
                        placeholder="e.g. Priya Sharma"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-phone"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Indian Mobile Number *
                      </label>
                      <input
                        id="inquiry-phone"
                        name="phone"
                        type="tel"
                        required
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="10-digit mobile (e.g. 9876543210)"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-email"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Email Address (Optional)
                      </label>
                      <input
                        id="inquiry-email"
                        name="email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="parent@example.com"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="inquiry-session"
                        className="block text-xs font-semibold text-[#202B45]"
                      >
                        Academic Session (Optional)
                      </label>
                      <input
                        id="inquiry-session"
                        name="academicSession"
                        type="text"
                        value={academicSession}
                        onChange={(e) => setAcademicSession(e.target.value)}
                        placeholder="e.g. 2026-27"
                        className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="inquiry-message"
                      className="block text-xs font-semibold text-[#202B45]"
                    >
                      Questions or Preferred Interaction Notes (Optional)
                    </label>
                    <textarea
                      id="inquiry-message"
                      name="message"
                      rows={3}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder="Transport route query, stream interest, or preferred callback window"
                      className="mt-1.5 w-full rounded-xl border border-[#E7E9F2] bg-white px-3.5 py-2.5 text-sm text-[#202B45] placeholder:text-slate-400 focus:border-[#5867D9] focus:outline-none focus:ring-2 focus:ring-[#5867D9]/20"
                    />
                  </div>

                  <p className="text-xs leading-relaxed text-[#64748B]">
                    Your inquiry details are shared strictly with the admissions office of{" "}
                    {profile.schoolName} for admissions communication.
                  </p>

                  <div className="pt-1">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#29365F] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-[#29365F]/20 transition hover:bg-[#5867D9] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                    >
                      {submitting ? "Submitting Inquiry..." : "Submit Admission Inquiry"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
