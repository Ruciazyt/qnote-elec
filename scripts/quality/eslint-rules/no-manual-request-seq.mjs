import { relativePath } from "./paths.mjs";

const HOOK_PATH = "src/renderer/hooks/ui/useLatestRequest.ts";

function isUseRefCall(node) {
    if (!node || node.type !== "CallExpression") return false;
    const callee = node.callee;
    if (callee.type === "Identifier") return callee.name === "useRef";
    if (callee.type === "MemberExpression" && callee.property.type === "Identifier") {
        return callee.property.name === "useRef";
    }
    return false;
}

function isNumericZero(node) {
    if (!node) return false;
    return node.type === "Literal" && node.value === 0;
}

export default {
    meta: {
        type: "problem",
        docs: {
            description: "渲染层别自己手写请求竞态计数器，统一用 useLatestRequest",
        },
        schema: [],
        messages: {
            manualRequestSeq:
                "{{name}} 是手写的请求竞态计数器：改用 src/renderer/hooks/ui/useLatestRequest.ts 的 useLatestRequest()，" +
                "它统一提供 begin / isCurrent / invalidate，避免各处复制竞态判断时漏掉其中一条分支",
        },
    },
    create(context) {
        const rel = relativePath(context);
        if (!rel.startsWith("src/renderer/")) return {};
        if (rel === HOOK_PATH) return {};

        const counters = new Map();
        const awaitFunctions = new WeakSet();

        function enclosingFunction(node) {
            const ancestors = context.sourceCode.getAncestors(node);
            for (let i = ancestors.length - 1; i >= 0; i -= 1) {
                const type = ancestors[i].type;
                if (
                    type === "FunctionDeclaration" ||
                    type === "FunctionExpression" ||
                    type === "ArrowFunctionExpression"
                ) {
                    return ancestors[i];
                }
            }
            return null;
        }

        function counterOf(node) {
            if (!node || node.type !== "MemberExpression") return null;
            if (node.object.type !== "Identifier") return null;
            if (node.property.type !== "Identifier" || node.property.name !== "current") return null;
            return counters.get(node.object.name) || null;
        }

        return {
            VariableDeclarator(node) {
                if (node.id.type !== "Identifier") return;
                if (!isUseRefCall(node.init)) return;
                if (!isNumericZero(node.init.arguments[0])) return;
                counters.set(node.id.name, {
                    name: node.id.name,
                    node,
                    incremented: false,
                    guarded: false,
                });
            },

            AwaitExpression(node) {
                const fn = enclosingFunction(node);
                if (fn) awaitFunctions.add(fn);
            },

            UpdateExpression(node) {
                const counter = counterOf(node.argument);
                if (!counter) return;
                counter.incremented = true;
            },

            AssignmentExpression(node) {
                const counter = counterOf(node.left);
                if (!counter) return;
                if (node.operator !== "+=" && node.operator !== "-=") return;
                counter.incremented = true;
            },

            BinaryExpression(node) {
                if (node.operator !== "===" && node.operator !== "!==") return;
                const left = counterOf(node.left);
                const right = counterOf(node.right);
                const counter = left || right;
                if (!counter) return;
                const other = left ? node.right : node.left;
                if (other.type !== "Identifier") return;
                if (other.name === counter.name) return;
                const fn = enclosingFunction(node);
                if (!fn || !awaitFunctions.has(fn)) return;
                counter.guarded = true;
            },

            "Program:exit"() {
                for (const counter of counters.values()) {
                    if (!counter.incremented) continue;
                    if (!counter.guarded) continue;
                    context.report({
                        node: counter.node,
                        messageId: "manualRequestSeq",
                        data: { name: counter.name },
                    });
                }
            },
        };
    },
};
