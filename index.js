import OpenAI from "openai";
import readline from "readline";
import "dotenv/config";
import { mockUsers } from "./mock-contacts.js";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Create a simple terminal interface
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// Step 1: update system prompt
const SYSTEM_PROMPT = `
 You are a helpful AI Contacts manager assistant.
 Use the available tools to access the contacts list when needed.
 If the question is not related to the provided contacts, just say you cannot answer that.
`;
const messages = [
  {
    role: "system",
    content: SYSTEM_PROMPT,
  },
];

const tools = [
  {
    type: "function",
    function: {
      name: "get_all_contacts",
      description: "Return the full contacts list for answering user questions.",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_contacts",
      description: "Find contacts by a simple search term.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search in name, city, or occupation.",
          },
        },
        required: ["query"],
      },
    },
  },
];

const toolFnsMap = {
  get_all_contacts: async () => {
    // This need not be a promise; used here to simulate a network call.
    return new Promise((resolve) => {
      setTimeout(() => resolve(mockUsers), 1000);
    });
  },
  find_contacts: async ({ query } = {}) => {
    const queryText = String(query ?? "").trim().toLowerCase();
    if (!queryText) return [];

    return mockUsers.filter((user) => {
      const fullName = [user.firstName, user.middleName, user.lastName]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const city = String(user.address?.city ?? "").toLowerCase();
      const occupation = String(user.occupation ?? "").toLowerCase();

      return (
        fullName.includes(queryText) ||
        city.includes(queryText) ||
        occupation.includes(queryText)
      );
    });
  },
};

const structuredResponseFormat = {
  type: "json_schema",
  json_schema: {
    name: "contact_response",
    schema: {
      type: "object",
      properties: {
        answer: { type: "string" },
        matches: {
          type: "array",
          items: {
            type: "object",
            properties: {
              fullName: { type: "string" },
              city: { type: "string" },
              occupation: { type: "string" },
            },
            required: ["fullName", "city", "occupation"],
            additionalProperties: false,
          },
        },
      },
      required: ["answer", "matches"],
      additionalProperties: false,
    },
    strict: true,
  },
};

async function main() {
  console.log("Chatbot ready. Type 'exit' to quit.\n");

  while (true) {
    const userInput = await ask("> ");

    if (userInput.toLowerCase() === "exit") {
      console.log("Goodbye!");
      rl.close();
      process.exit(0);
    }

    // Step 2: Push new user message into conversation history
    messages.push({ role: "user", content: userInput });

    try {
      // Step 3: Call OpenAI Chat Completions API with tools
      const response = await client.chat.completions.create({
        model: "gpt-4.1-mini",
        messages,
        tools,
        response_format: structuredResponseFormat,
      });


      const assistantMessage = response.choices[0].message;

      // Step 4: If assistant detects a tool that you can use, this check would pass.
      if (assistantMessage.tool_calls?.length) {
        messages.push(assistantMessage);

        // Step 5:  call the available tool.
        for (const toolCall of assistantMessage.tool_calls) {
          const toolFn = toolFnsMap[toolCall.function.name];
          const toolArgs = toolCall.function.arguments
            ? JSON.parse(toolCall.function.arguments)
            : undefined;
          console.log(`calling ${toolCall.function.name} to get results`);

          const toolResult = toolFn
            ? await toolFn(toolArgs)
            : { error: `Unknown tool: ${toolCall.function.name}` };

         // Step 6: Pass back the tool response as context back to LLM
          messages.push({
            role: "tool",
            tool_call_id: toolCall.id,
            content: JSON.stringify(toolResult),
          });
        }

        // Step 7: Make another call with tool response as context and the original question
        const followUp = await client.chat.completions.create({
          model: "gpt-4.1-mini",
          messages,
          response_format: structuredResponseFormat,
        });

        // Step 8: Return the final response.
        const finalReply = followUp.choices[0].message.content ?? "";
        console.log("\nAssistant:", finalReply, "\n");
        messages.push({ role: "assistant", content: finalReply });
      } else {
        const assistantReply = assistantMessage.content ?? "";
        console.log("\nAssistant:", assistantReply, "\n");
        messages.push({ role: "assistant", content: assistantReply });
      }
    } catch (error) {
      console.error("Error:", error);
    }
  }
}

// Helper function to prompt for input
function ask(query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

main();
