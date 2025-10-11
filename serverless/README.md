# Serverless ingest for CloudWatch

This folder provides a minimal Lambda handler that accepts batched telemetry from the HLS dashboard and publishes CloudWatch metrics via PutMetricData. It also includes a sample CloudWatch Dashboard JSON.

## Contents

- handler.mjs — Lambda entrypoint (Node 20.x). Uses AWS SDK v3 (`@aws-sdk/client-cloudwatch`).
- dashboard.json — Sample CloudWatch dashboard with BufferSeconds, BitrateKbps, QualityScore, LiveLatency, and frame counters.
 - control webhook — lightweight forwarder for program.output decisions (POST /control).

## IAM Policy

Attach the following policy to the Lambda role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "cloudwatch:PutMetricData"
      ],
      "Resource": "*",
      "Condition": {
        "StringEquals": { "cloudwatch:namespace": ["HLS_Dash", "${your_namespace}"] }
      }
    }
  ]
}
```

Optionally add API Gateway execution permissions if using IAM auth.

## Deployment options

### AWS SAM

- Template snippet:

```yaml
Resources:
  IngestFunction:
    Type: AWS::Serverless::Function
    Properties:
      Runtime: nodejs20.x
      Handler: handler.handler
      CodeUri: serverless/
      MemorySize: 256
      Timeout: 10
      Policies:
        - CloudWatchPutMetricPolicy:
            LogGroupName: "/aws/lambda/ingest"
      Environment:
        Variables:
          NODE_OPTIONS: "--enable-source-maps"
  IngestApi:
    Type: AWS::Serverless::Api
    Properties:
      StageName: prod
      Cors: "*"
      Auth: { ApiKeyRequired: false }
      DefinitionBody:
        openapi: 3.0.1
        info: { title: ingest, version: 1.0.0 }
        paths:
          /ingest:
            post:
              x-amazon-apigateway-integration:
                uri: !Sub arn:aws:apigateway:${AWS::Region}:lambda:path/2015-03-31/functions/${IngestFunction.Arn}/invocations
                httpMethod: POST
                type: aws_proxy
```

Deploy:

```sh
sam build && sam deploy --guided
```

### Serverless Framework

Minimal `serverless.yml`:

```yaml
service: hls-dash-ingest
provider:
  name: aws
  runtime: nodejs20.x
  region: us-east-1
functions:
  ingest:
    handler: serverless/handler.handler
    events:
      - httpApi:
          path: /ingest
          method: post
          cors: true
plugins: []
```

Deploy:

```sh
sls deploy
```

### Terraform (outline)

- aws_lambda_function with runtime nodejs20.x and filename `serverless/handler.mjs`
- aws_apigatewayv2_api + integration + route for POST /ingest
- aws_cloudwatch_dashboard resource using `serverless/dashboard.json` (use Terraform templatefile for variables)

## Frontend configuration

In `public/metrics-config.json` set:

```json
{
  "enabled": true,
  "apiUrl": "https://<api-id>.execute-api.<region>.amazonaws.com/prod/ingest",
  "namespace": "HLS_Dash",
  "tenant": "demo",
  "jira": {
    "enabled": false,
    "apiUrl": "https://your-backend.example.com/jira",
    "threshold": "critical"
  }
}
```

This enables periodic batching of metrics to the ingest endpoint and optional auto-Jira creation if a Jira proxy endpoint is provided.

### Control plane webhook

Optionally set an environment variable on the Lambda:

```
CONTROL_PLANE_WEBHOOK_URL=https://your-control.example.com/program
```

The frontend can be configured to call the control webhook via runtime config or URL query:

```
{
  "controlPlaneWebhookUrl": "https://<api-id>.execute-api.<region>.amazonaws.com/prod/control"
}
```

Or append `?control=https://.../control` to the dashboard URL. The player emits program.output decisions: `live`, `slate_brb`, and `ad`.
