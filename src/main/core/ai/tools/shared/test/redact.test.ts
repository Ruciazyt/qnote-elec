import { describe, expect, it } from "vitest";
import { redactSecrets } from "../redact";

describe("令牌脱敏", () => {
  it("遮掉 GitLab 各类令牌", () => {
    expect(redactSecrets("token glpat-abcdefgh12345678 here")).not.toContain("glpat-abcdefgh");
    expect(redactSecrets("token glrt-abcdefgh12345678 here")).not.toContain("glrt-abcdefgh");
    expect(redactSecrets("token glptt-abcdefgh12345678 here")).not.toContain("glptt-abcdefgh");
  });

  it("遮掉 GitHub 令牌", () => {
    expect(redactSecrets("token ghp_abcdefgh12345678 here")).not.toContain("ghp_abcdefgh");
    expect(redactSecrets("token github_pat_abcdefgh12345678 here")).not.toContain("github_pat_abcdefgh");
  });

  it("遮掉 QNote 自己的 relay 令牌", () => {
    expect(redactSecrets("token qnrelay_abcdefgh12345678 here")).not.toContain("qnrelay_abcdefgh");
  });

  it("遮掉请求头里的令牌", () => {
    expect(redactSecrets("Authorization: Bearer supersecretvalue")).not.toContain("supersecretvalue");
    expect(redactSecrets("PRIVATE-TOKEN: supersecretvalue")).not.toContain("supersecretvalue");
  });

  it("遮掉 URL 里的令牌参数", () => {
    expect(redactSecrets("https://gitlab.example.com/x?private_token=abcdefgh12345678")).not.toContain(
      "abcdefgh12345678"
    );
    expect(redactSecrets("https://gitlab.example.com/x?access_token=abcdefgh12345678")).not.toContain(
      "abcdefgh12345678"
    );
  });

  it("遮掉 runner 的 trigger URL 里的令牌", () => {
    const url =
      "https://gitlab.example.com/api/v4/projects/1/ref/main/trigger/pipeline?token=glptt-abcdefgh12345678";
    const masked = redactSecrets(url);
    expect(masked).not.toContain("glptt-abcdefgh12345678");
    expect(masked).toContain("?token=");
  });

  it("空串与普通文本原样返回", () => {
    expect(redactSecrets("")).toBe("");
    expect(redactSecrets("普通内容没有令牌")).toBe("普通内容没有令牌");
  });
});
