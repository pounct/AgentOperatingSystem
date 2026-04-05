"use client";

import { useState, useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePhoenixApi } from "@/hooks/usePhoenixApi";
import { useGenerateText } from "@/hooks/usePhoenixApi";
import { DEMO_API_KEYS, MODEL_PRICING } from "@/lib/phoenix-api";
import { Play, Copy, Check, Terminal, Clock, Zap, AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";

export function ApiPlayground() {
  const { models, providers } = usePhoenixApi();
  const { loading, response, error, generate, reset } = useGenerateText();

  const [apiKey, setApiKey] = useState("demo_pro");
  const [selectedModel, setSelectedModel] = useState("llama3.2:latest");
  const [prompt, setPrompt] = useState("Explain what makes a great API design.");
  const [copied, setCopied] = useState(false);

  // Get all models as flat list
  const allModels = useMemo(() => {
    if (!models?.models) return [];
    const modelList: string[] = [];
    Object.values(models.models).forEach((providerModels) => {
      modelList.push(...providerModels);
    });
    return [...new Set(modelList)];
  }, [models]);

  // Handle generate
  const handleGenerate = async () => {
    if (!apiKey || !prompt) return;
    await generate(apiKey, prompt, selectedModel);
  };

  // Handle copy
  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Generate curl command
  const curlCommand = `curl -X POST "http://localhost:8000/v1/generate?XTransformPort=8000" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "prompt": "${prompt.replace(/"/g, '\\"')}",
    "model": "${selectedModel}"
  }'`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold">API Playground</h2>
        <p className="text-muted-foreground">Test Phoenix API endpoints interactively</p>
      </div>

      {/* Demo Keys */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm">Demo API Keys</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {DEMO_API_KEYS.map((demo) => (
              <Button
                key={demo.key}
                variant={apiKey === demo.key ? "default" : "outline"}
                size="sm"
                onClick={() => setApiKey(demo.key)}
              >
                {demo.name} (${demo.budget})
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Request Builder */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Terminal className="h-5 w-5" />
              Request Builder
            </CardTitle>
            <CardDescription>Configure your API request</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* API Key Input */}
            <div className="space-y-2">
              <Label htmlFor="api-key">API Key</Label>
              <Input
                id="api-key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Enter your API key"
              />
            </div>

            {/* Model Select */}
            <div className="space-y-2">
              <Label htmlFor="model">Model</Label>
              <Select value={selectedModel} onValueChange={setSelectedModel}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a model" />
                </SelectTrigger>
                <SelectContent>
                  {allModels.map((model) => (
                    <SelectItem key={model} value={model}>
                      {model}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {MODEL_PRICING[selectedModel] && (
                <div className="flex gap-2 mt-1">
                  {MODEL_PRICING[selectedModel].capabilities.map((cap) => (
                    <Badge key={cap} variant="outline" className="text-xs">
                      {cap}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Prompt */}
            <div className="space-y-2">
              <Label htmlFor="prompt">Prompt</Label>
              <Textarea
                id="prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Enter your prompt..."
                rows={4}
              />
            </div>

            {/* Generate Button */}
            <Button
              onClick={handleGenerate}
              disabled={loading || !apiKey || !prompt}
              className="w-full"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 mr-2" />
                  Generate
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        {/* Response Viewer */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Zap className="h-5 w-5" />
                  Response
                </CardTitle>
                <CardDescription>API response will appear here</CardDescription>
              </div>
              {response && (
                <Button variant="outline" size="sm" onClick={() => handleCopy(response.response)}>
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-3">
                <div className="h-4 bg-muted animate-pulse rounded w-3/4" />
                <div className="h-4 bg-muted animate-pulse rounded w-full" />
                <div className="h-4 bg-muted animate-pulse rounded w-5/6" />
                <div className="h-4 bg-muted animate-pulse rounded w-2/3" />
              </div>
            ) : error ? (
              <div className="p-4 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-5 w-5 text-red-500 mt-0.5" />
                  <div>
                    <p className="font-medium text-red-700 dark:text-red-400">
                      {error.error.code}
                    </p>
                    <p className="text-sm text-red-600 dark:text-red-300 mt-1">
                      {error.error.message}
                    </p>
                  </div>
                </div>
              </div>
            ) : response ? (
              <div className="space-y-4">
                {/* Response Stats */}
                <div className="flex flex-wrap gap-4 text-sm">
                  <Badge variant="outline" className="gap-1">
                    <Clock className="h-3 w-3" />
                    {response.latency_ms}ms
                  </Badge>
                  <Badge variant="outline">
                    {response.usage.input_tokens} in / {response.usage.output_tokens} out
                  </Badge>
                  <Badge variant="outline">${response.cost.toFixed(6)}</Badge>
                  <Badge variant="secondary">{response.provider}</Badge>
                </div>

                {/* Response Text */}
                <div className="rounded-lg border overflow-hidden">
                  <SyntaxHighlighter
                    language="markdown"
                    style={oneDark}
                    customStyle={{
                      margin: 0,
                      padding: "1rem",
                      maxHeight: "400px",
                      overflow: "auto",
                    }}
                  >
                    {response.response}
                  </SyntaxHighlighter>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-muted-foreground">
                <Terminal className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Click &quot;Generate&quot; to test the API</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Code Examples */}
      <Card>
        <CardHeader>
          <CardTitle>Code Example</CardTitle>
          <CardDescription>Copy this curl command to test from your terminal</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="curl">
            <TabsList>
              <TabsTrigger value="curl">cURL</TabsTrigger>
              <TabsTrigger value="python">Python</TabsTrigger>
              <TabsTrigger value="javascript">JavaScript</TabsTrigger>
            </TabsList>
            <TabsContent value="curl" className="mt-4">
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute right-2 top-2"
                  onClick={() => handleCopy(curlCommand)}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
                <SyntaxHighlighter
                  language="bash"
                  style={oneDark}
                  customStyle={{
                    margin: 0,
                    padding: "1rem",
                    borderRadius: "0.5rem",
                  }}
                >
                  {curlCommand}
                </SyntaxHighlighter>
              </div>
            </TabsContent>
            <TabsContent value="python" className="mt-4">
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute right-2 top-2"
                  onClick={() =>
                    handleCopy(`import requests

response = requests.post(
    "http://localhost:8000/v1/generate?XTransformPort=8000",
    headers={
        "Content-Type": "application/json",
        "X-API-Key": "${apiKey}"
    },
    json={
        "prompt": "${prompt}",
        "model": "${selectedModel}"
    }
)
print(response.json())`)
                  }
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
                <SyntaxHighlighter
                  language="python"
                  style={oneDark}
                  customStyle={{
                    margin: 0,
                    padding: "1rem",
                    borderRadius: "0.5rem",
                  }}
                >
                  {`import requests

response = requests.post(
    "http://localhost:8000/v1/generate?XTransformPort=8000",
    headers={
        "Content-Type": "application/json",
        "X-API-Key": "${apiKey}"
    },
    json={
        "prompt": "${prompt}",
        "model": "${selectedModel}"
    }
)
print(response.json())`}
                </SyntaxHighlighter>
              </div>
            </TabsContent>
            <TabsContent value="javascript" className="mt-4">
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute right-2 top-2"
                  onClick={() =>
                    handleCopy(`const response = await fetch(
  "http://localhost:8000/v1/generate?XTransformPort=8000",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": "${apiKey}"
    },
    body: JSON.stringify({
      prompt: "${prompt}",
      model: "${selectedModel}"
    })
  }
);

const data = await response.json();
console.log(data);`)
                  }
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </Button>
                <SyntaxHighlighter
                  language="javascript"
                  style={oneDark}
                  customStyle={{
                    margin: 0,
                    padding: "1rem",
                    borderRadius: "0.5rem",
                  }}
                >
                  {`const response = await fetch(
  "http://localhost:8000/v1/generate?XTransformPort=8000",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": "${apiKey}"
    },
    body: JSON.stringify({
      prompt: "${prompt}",
      model: "${selectedModel}"
    })
  }
);

const data = await response.json();
console.log(data);`}
                </SyntaxHighlighter>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* API Endpoints Reference */}
      <Card>
        <CardHeader>
          <CardTitle>Available Endpoints</CardTitle>
          <CardDescription>Phoenix API endpoint reference</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {[
              { method: "GET", path: "/health", desc: "Health check" },
              { method: "GET", path: "/v1/models", desc: "List all models" },
              { method: "GET", path: "/v1/providers/status", desc: "Provider status" },
              { method: "GET", path: "/v1/usage", desc: "Usage statistics (auth required)" },
              { method: "POST", path: "/v1/generate", desc: "Generate text (auth + budget)" },
              { method: "POST", path: "/v1/chat/completions", desc: "OpenAI-compatible chat" },
            ].map((endpoint) => (
              <div
                key={endpoint.path}
                className="flex items-center justify-between p-3 rounded-lg border"
              >
                <div className="flex items-center gap-3">
                  <Badge
                    variant={
                      endpoint.method === "GET"
                        ? "default"
                        : endpoint.method === "POST"
                        ? "secondary"
                        : "outline"
                    }
                  >
                    {endpoint.method}
                  </Badge>
                  <code className="text-sm font-mono">{endpoint.path}</code>
                </div>
                <span className="text-sm text-muted-foreground">{endpoint.desc}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
