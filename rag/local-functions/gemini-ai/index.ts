
import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function toBase64(bytes: Uint8Array): string {
  let binary = "";

  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

Deno.serve(async (req: Request) => {
  const headers = {
    ...corsHeaders,
    "Content-Type": "application/json",
  };

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Local preview only. Never serve requests from a hosted project.
    if (Deno.env.get("RAG_STAGE_PROJECT_REF") !== "local-eduprompt" ||
        Deno.env.get("SUPABASE_URL") !== "http://kong:8000") {
      return new Response(JSON.stringify({ error: "Local preview only." }), { status: 503, headers });
    }
    if (req.method !== "POST") {
      return new Response(
        JSON.stringify({ error: "Only POST requests are allowed." }),
        { status: 405, headers }
      );
    }

    const authorization = req.headers.get("Authorization");

    if (!authorization) {
      return new Response(
        JSON.stringify({ error: "Please log in first." }),
        { status: 401, headers }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY");
    const geminiKey = Deno.env.get("GEMINI_API_KEY");

    if (!supabaseUrl || !supabaseKey || !geminiKey) {
      throw new Error("A required server configuration is missing.");
    }

    // Use the signed-in student's token so database and
    // private Storage access remain protected by RLS.
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: { Authorization: authorization },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: "Your login session is invalid. Please log in again." }),
        { status: 401, headers }
      );
    }

    const { prompt, documentId } = await req.json();

    if (
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 12000
    ) {
      return new Response(
        JSON.stringify({ error: "Please enter a valid question (maximum 12,000 characters)." }),
        { status: 400, headers }
      );
    }

    const parts: Array<Record<string, unknown>> = [];

    // If a PDF is selected, retrieve only that student's document.
    if (documentId) {
      if (typeof documentId !== "string") {
        return new Response(
          JSON.stringify({ error: "Invalid document selection." }),
          { status: 400, headers }
        );
      }

      const { data: document, error: documentError } = await supabase
        .from("documents")
        .select("id, file_name, storage_path, mime_type, size_bytes")
        .eq("id", documentId)
        .eq("user_id", user.id)
        .single();

      if (documentError || !document) {
        return new Response(
          JSON.stringify({ error: "Document not found or you do not have access to it." }),
          { status: 404, headers }
        );
      }

      if (document.mime_type !== "application/pdf") {
        return new Response(
          JSON.stringify({ error: "Only PDF documents are supported." }),
          { status: 400, headers }
        );
      }

      const { data: pdf, error: downloadError } = await supabase.storage
        .from("study-documents")
        .download(document.storage_path);

      if (downloadError || !pdf) {
        console.error("PDF download error:", downloadError?.message);

        return new Response(
          JSON.stringify({ error: "Could not download your PDF from Storage." }),
          { status: 500, headers }
        );
      }

      // Keep inline PDF requests within a practical size limit.
      if (pdf.size > 15 * 1024 * 1024) {
        return new Response(
          JSON.stringify({
            error: "This PDF is larger than 15 MB. Please upload a smaller PDF.",
          }),
          { status: 413, headers }
        );
      }

      const bytes = new Uint8Array(await pdf.arrayBuffer());

      parts.push({
        inline_data: {
          mime_type: "application/pdf",
          data: toBase64(bytes),
        },
      });

      parts.push({
        text:
          `The student selected the PDF "${document.file_name}". ` +
          "Answer using this PDF as the primary source. " +
          "If the answer is not present in the PDF, clearly say so. " +
          "Do not invent information from the document.\n\n" +
          prompt.trim(),
      });
    } else {
      parts.push({ text: prompt.trim() });
    }

    const geminiResponse = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 3000,
          },
        }),
      }
    );

    const result = await geminiResponse.json();

    if (!geminiResponse.ok) {
      console.error("Gemini API error:", result.error?.message);

      return new Response(
        JSON.stringify({
          error: result.error?.message ?? "Gemini request failed.",
        }),
        { status: 502, headers }
      );
    }

    const answer =
      result.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text ?? "")
        .join("") ?? "";

    if (!answer) {
      return new Response(
        JSON.stringify({ error: "Gemini returned an empty answer." }),
        { status: 502, headers }
      );
    }

    return new Response(
      JSON.stringify({ answer }),
      { status: 200, headers }
    );
  } catch (error) {
    console.error("Function error:", error);

    return new Response(
      JSON.stringify({
        error: error instanceof Error
          ? error.message
          : "Something went wrong.",
      }),
      { status: 500, headers }
    );
  }
});

