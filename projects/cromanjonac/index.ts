import * as cloudflare from "@pulumi/cloudflare";
import * as digitalocean from "@pulumi/digitalocean";
import * as k8s from "@pulumi/kubernetes";
import * as pulumi from "@pulumi/pulumi";
import * as app from "./src/resources/app/index.js";
import * as cluster from "./src/resources/cluster/index.js";
import * as gateway from "./src/resources/gateway/index.js";
import * as monitoring from "./src/resources/monitoring/index.js";
import * as security from "./src/resources/security/index.js";
import { createMysqlConnectionString } from "./src/utils/index.js";

const domain = "zth.dev";
const zarafleetDomain = "zarafleet.com";
const cromanjonacDomain = "cromanjonac.dev";
const belibrkDomain = "belibrk.makeup";
const fmsUrl = `old.${zarafleetDomain}`;
const snapshooterIps = [
	"174.138.101.117",
	"209.38.181.248",
	"209.38.181.204",
] as const;
const fmsMysqlFlags = {
	zeroDateTimeBehavior: "round",
	serverTimezone: "UTC",
	allowPublicKeyRetrieval: "true",
	"ssl-mode": "REQUIRED",
	allowMultiQueries: "true",
	autoReconnect: "true",
	useUnicode: "yes",
	characterEncoding: "UTF-8",
	"sessionVariables=sql_require_primary_key": "1",
};

function resources(): unknown {
	const config = new pulumi.Config();
	const cloudflareConfig = new pulumi.Config("cloudflare");
	const region = config.require("region");

	const vpc = new digitalocean.Vpc("network", {
		name: "cromanjonac-hq",
		region,
	});

	const kubernetes = new cluster.DigitalOceanCluster("kubernetes", {
		name: "cromanjonac",
		version: "1.34.13-do.1",
		vmSize: "s-4vcpu-8gb",
		nodePoolName: "engine",
		nodePoolTags: [],
		vpc,
		region,
	});

	const fmsDatabaseCluster = new digitalocean.DatabaseCluster(
		"fms-db-cluster",
		{
			name: "fms-mysql",
			engine: "mysql",
			version: "8.4",
			size: digitalocean.DatabaseSlug.DB_1VPCU1GB,
			nodeCount: 1,
			region,
			privateNetworkUuid: vpc.id,
			maintenanceWindows: [
				{
					day: "sunday",
					hour: "03:00:00",
				},
			],
		},
		{ protect: true },
	);

	const fmsDatabaseUser = new digitalocean.DatabaseUser("fms-db-app-user", {
		name: "backend",
		clusterId: fmsDatabaseCluster.id,
	});

	const fmsDatabase = new digitalocean.DatabaseDb(
		"fms-db",
		{
			name: "fleet-management",
			clusterId: fmsDatabaseCluster.id,
		},
		{
			protect: true,
		},
	);

	new digitalocean.DatabaseUser(
		"fms-db-backup-user",
		{
			name: "snapshooter",
			clusterId: fmsDatabaseCluster.id,
		},
		{
			protect: true,
		},
	);

	new digitalocean.DatabaseFirewall("fms-db-access-control", {
		rules: [
			{ type: "k8s", value: kubernetes.cluster.id },
			...snapshooterIps.map((ip) => ({
				type: "ip_addr",
				value: ip,
			})),
		],
		clusterId: fmsDatabaseCluster.id,
	});

	const fmsDbConnection = {
		url: createMysqlConnectionString({
			host: fmsDatabaseCluster.privateHost,
			port: fmsDatabaseCluster.port,
			database: fmsDatabase.name,
			flags: fmsMysqlFlags,
		}),
		user: fmsDatabaseUser.name,
		password: fmsDatabaseUser.password,
	} satisfies app.DatabaseConnection;

	const backupStorage = new digitalocean.SpacesBucket(
		"fms-backup",
		{
			name: "fms-backup",
			acl: "private",
			region,
		},
		{ protect: true },
	);

	new digitalocean.Project("project", {
		name: "Cromanjonac",
		environment: "Production",
		description: "Single cluster to rule them all",
		purpose: "Web Application",
		resources: [
			kubernetes.cluster.clusterUrn,
			fmsDatabaseCluster.clusterUrn,
			backupStorage.bucketUrn,
		],
	});

	const domainSlug = "zth-dev";
	const dnsZone = new cloudflare.Zone(
		`${domainSlug}-zone`,
		{
			name: domain,
			account: {
				id: "f6f07d41cae3f7e691aeaf018292e276",
			},
			type: "full",
		},
		{
			protect: true,
		},
	);

	const mxRecords = [
		{ name: dnsZone.name, priority: 1, value: "aspmx.l.google.com" },
		{ name: dnsZone.name, priority: 5, value: "alt1.aspmx.l.google.com" },
		{ name: dnsZone.name, priority: 5, value: "alt2.aspmx.l.google.com" },
		{ name: dnsZone.name, priority: 10, value: "alt3.aspmx.l.google.com" },
		{ name: dnsZone.name, priority: 10, value: "alt4.aspmx.l.google.com" },
	];

	mxRecords.forEach((record, index) => {
		new cloudflare.DnsRecord(`zth-dev-mx-${index}`, {
			zoneId: dnsZone.id,
			name: record.name,
			type: "MX",
			content: record.value,
			priority: record.priority,
			ttl: 3600,
		});
	});

	const txtRecords = [
		{
			name: pulumi.interpolate`_dmarc.${dnsZone.name}`,
			ttl: 3600,
			value:
				'"v=DMARC1;  p=none; rua=mailto:60c475918b8b4cb188e919bd2dd2b1b8@dmarc-reports.cloudflare.net;"',
		},
		{
			name: dnsZone.name,
			ttl: 3600,
			value:
				'"google-site-verification=NZG41fnGV15ayrcCJ6-tS1_Qk-BE6Ynhw25KOLnRV7o"',
		},
		{
			name: dnsZone.name,
			ttl: 3600,
			value: '"v=spf1 include:_spf.google.com ~all"',
		},
		{
			name: pulumi.interpolate`google._domainkey.${dnsZone.name}`,
			ttl: 3600,
			value:
				'"v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAoTwLIgTUUc24nH1+ZENiCsHrUyvzUOuHt2QaoQohikwT8P2F+tJQ+GtVvFlN8WvysFVznFWGpDtFEObwirUc+sNSGyKjPgfIeig9lhA1iyPz8A16UWxA/xcUBZ3lFR2DtYa1PVfsFiGtLVsy4b/dlZ/kZH9oJdpqqudpzVeoUIaC+HYT4izMxMHy1nLDlgFzt" "ICozPfWVZZkmmUvD792DcnQIperMOQRnRzhWFGE+EBwOsR1szfSCjc+8h8HjPregN7SsGTSYPYYu0nCZDjjXJhFLiZfP6X5bsaAcKxXYKiiRpClDpf01rOzijP5Dpp16OKE9qy9R/p64Zfl67qgJwIDAQAB"',
		},
	];

	txtRecords.forEach((record, index) => {
		new cloudflare.DnsRecord(`zth-dev-txt-${index}`, {
			zoneId: dnsZone.id,
			name: record.name,
			type: "TXT",
			content: record.value,
			ttl: record.ttl,
		});
	});

	const hostnames = [dnsZone.name, pulumi.interpolate`*.${dnsZone.name}`];
	pulumi.all(hostnames).apply((hosts) => {
		hosts.forEach((hostname, index) => {
			new cloudflare.DnsRecord(`zth-dev-a-${index}`, {
				zoneId: dnsZone.id,
				name: hostname,
				type: "A",
				content: "157.245.20.9",
				ttl: 1800,
			});
		});
	});

	const cloudflareAccount = {
		email: "mate.nakic3@gmail.com",
		token: cloudflareConfig.requireSecret("apiToken"),
	};

	setupKubernetesResources(
		kubernetes.provider,
		pulumi.interpolate`do-${region}-${kubernetes.cluster.name}`,
		cloudflareAccount,
		fmsDbConnection,
	);

	return {
		nameservers: dnsZone.nameServers,
	};
}

function setupKubernetesResources(
	provider: k8s.Provider,
	clusterName: pulumi.Input<string>,
	cloudflareAccount: {
		email: pulumi.Input<string>;
		token: pulumi.Input<string>;
	},
	databaseConnection: app.DatabaseConnection,
) {
	const config = new pulumi.Config();

	const kubernetesComponentOptions = {
		providers: {
			kubernetes: provider,
		},
	};

	const gatewayAPI = new k8s.yaml.ConfigFile(
		"gateway-api-crd",
		{
			file: "https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.6.1/standard-install.yaml",
		},
		{ provider },
	);

	new monitoring.GrafanaAlloy(
		"monitoring",
		{
			clusterName,
			cloudAccessPolicyToken: config.requireSecret(
				"grafana-kubernetes-integration-token",
			),
		},
		kubernetesComponentOptions,
	);

	const gatewayConfig = {
		name: "default-gateway",
		namespace: "default",
	};

	const certManager = new security.CertManager(
		"cert-manager",
		{},
		kubernetesComponentOptions,
	);

	const gatewayController = new gateway.EnvoyGateway(
		"envoy-gateway",
		{},
		{
			...kubernetesComponentOptions,
			dependsOn: [gatewayAPI],
		},
	);

	const cloudflareSecret = new k8s.core.v1.Secret(
		"cloudflare-api-token",
		{
			metadata: {
				namespace: certManager.namespaceName,
			},
			stringData: {
				"api-token": cloudflareAccount.token,
			},
		},
		{ provider },
	);

	const certificateSecretName = "letsencrypt-prod-private-key";
	const issuer = new k8s.apiextensions.CustomResource(
		"letsencrypt-issuer",
		{
			apiVersion: "cert-manager.io/v1",
			kind: "ClusterIssuer",
			metadata: {
				name: "letsencrypt-production",
			},
			spec: {
				acme: {
					server: "https://acme-v02.api.letsencrypt.org/directory",
					email: cloudflareAccount.email,
					privateKeySecretRef: { name: certificateSecretName },
					solvers: [
						{
							dns01: {
								cloudflare: {
									apiTokenSecretRef: {
										name: cloudflareSecret.metadata.name,
										key: "api-token",
									},
								},
							},
						},
					],
				},
			},
		},
		{
			provider,
			dependsOn: [certManager],
			deleteBeforeReplace: true,
		},
	);

	const certificate = new k8s.apiextensions.CustomResource(
		"zth-dev-certificate",
		{
			apiVersion: "cert-manager.io/v1",
			kind: "Certificate",
			metadata: {
				name: "zth-dev",
			},
			spec: {
				secretName: certificateSecretName,
				issuerRef: {
					name: issuer.metadata.name,
					kind: issuer.kind,
				},
				commonName: domain,
				dnsNames: [
					domain,
					`*.${domain}`,
					zarafleetDomain,
					`*.${zarafleetDomain}`,
					cromanjonacDomain,
					"zarapromet.hr",
					belibrkDomain,
				],
			},
		},
		{ provider },
	);

	const gatewayInstance = new k8s.apiextensions.CustomResource(
		"primary-gateway",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "Gateway",
			metadata: {
				name: gatewayConfig.name,
				namespace: gatewayConfig.namespace,
			},
			spec: {
				gatewayClassName: gatewayController.gatewayClassName,
				listeners: [
					{
						name: "http",
						protocol: "HTTP",
						port: 80,
						allowedRoutes: {
							namespaces: { from: "All" },
							kinds: [{ kind: "HTTPRoute" }],
						},
					},
					{
						name: "https",
						protocol: "HTTPS",
						port: 443,
						tls: {
							mode: "Terminate",
							certificateRefs: [
								{
									name: certificateSecretName,
								},
							],
						},
						allowedRoutes: {
							namespaces: { from: "All" },
							kinds: [{ kind: "HTTPRoute" }],
						},
					},
					{
						name: "teltonika",
						protocol: "TCP",
						port: 8400,
						allowedRoutes: {
							namespaces: { from: "All" },
							kinds: [{ kind: "TCPRoute" }],
						},
					},
				],
			},
		},
		{
			provider,
			deleteBeforeReplace: true,
			dependsOn: [certificate],
		},
	);

	const traccar = new app.TraccarServer(
		"traccar",
		{
			databaseConnection: databaseConnection,
			emailPassword: config.requireSecret("traccar-email-password"),
		},
		kubernetesComponentOptions,
	);

	new k8s.apiextensions.CustomResource(
		"traccar-teltonika-route",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "TCPRoute",
			metadata: {
				namespace: traccar.namespace.metadata.name,
			},
			spec: {
				parentRefs: [
					{
						name: gatewayInstance.metadata.name,
						namespace: gatewayInstance.metadata.namespace,
						sectionName: "teltonika",
					},
				],
				rules: [
					{
						backendRefs: [
							{
								name: traccar.service.metadata.name,
								port: traccar.service.spec.ports[1].port,
							},
						],
					},
				],
			},
		},
		{
			provider,
		},
	);

	new k8s.apiextensions.CustomResource(
		"traccar-web-route",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "HTTPRoute",
			metadata: {
				namespace: traccar.namespace.metadata.name,
			},
			spec: {
				parentRefs: [
					{
						name: gatewayInstance.metadata.name,
						namespace: gatewayInstance.metadata.namespace,
						sectionName: "https",
					},
				],
				hostnames: [fmsUrl],
				rules: [
					{
						matches: [
							{
								path: {
									type: "PathPrefix",
									value: "/",
								},
							},
						],
						backendRefs: [
							{
								name: traccar.service.metadata.name,
								port: traccar.service.spec.ports[0].port,
							},
						],
					},
				],
			},
		},
		{
			provider,
		},
	);

	const cromanjonacHomepage = new app.CromanjonacHomePage(
		"cromanjonac-homepage",
		{
			cpu: "0.02",
			memory: "100Mi",
		},
		kubernetesComponentOptions,
	);

	new k8s.apiextensions.CustomResource(
		"cromanjonac-homepage-route",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "HTTPRoute",
			metadata: {
				namespace: cromanjonacHomepage.namespaceName,
			},
			spec: {
				parentRefs: [
					{
						name: gatewayInstance.metadata.name,
						namespace: gatewayInstance.metadata.namespace,
						sectionName: "https",
					},
				],
				hostnames: [cromanjonacDomain],
				rules: [
					{
						matches: [
							{
								path: {
									type: "PathPrefix",
									value: "/",
								},
							},
						],
						backendRefs: [
							{
								name: cromanjonacHomepage.serviceName,
								port: cromanjonacHomepage.servicePort,
							},
						],
					},
				],
			},
		},
		{
			provider,
		},
	);

	const zaraprometHomepage = new app.ZaraPrometHomePage(
		"zarapromet-homepage",
		{
			cpu: "0.09",
			memory: "200Mi",
		},
		kubernetesComponentOptions,
	);

	new k8s.apiextensions.CustomResource(
		"zarapromet-homepage-route",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "HTTPRoute",
			metadata: {
				namespace: zaraprometHomepage.namespaceName,
			},
			spec: {
				parentRefs: [
					{
						name: gatewayInstance.metadata.name,
						namespace: gatewayInstance.metadata.namespace,
						sectionName: "https",
					},
				],
				hostnames: [`zarapromet.hr`],
				rules: [
					{
						matches: [
							{
								path: {
									type: "PathPrefix",
									value: "/",
								},
							},
						],
						backendRefs: [
							{
								name: zaraprometHomepage.serviceName,
								port: zaraprometHomepage.servicePort,
							},
						],
					},
				],
			},
		},
		{
			provider,
		},
	);

	const containerRegistryCredentials = {
		url: config.require("container-registry-url"),
		username: config.require("container-registry-user"),
		password: config.requireSecret("container-registry-token"),
	};

	const belibrkHomepage = new app.BelibrkHomePage(
		"belibrk-homepage",
		{
			cpu: "0.09",
			memory: "200Mi",
			registryCredentials: containerRegistryCredentials,
			image: {
				repository: "cromanjonac/belibrk.makeup",
				tag: "latest",
				digest:
					"sha256:52bfdf472ff758cbde530cc9db4993e80ea4292208e825ce569963a4b406f456",
			},
		},
		kubernetesComponentOptions,
	);

	const belibrkHomepageRoute = new k8s.apiextensions.CustomResource(
		"belibrk-homepage-route",
		{
			apiVersion: "gateway.networking.k8s.io/v1",
			kind: "HTTPRoute",
			metadata: {
				namespace: belibrkHomepage.namespaceName,
			},
			spec: {
				parentRefs: [
					{
						name: gatewayInstance.metadata.name,
						namespace: gatewayInstance.metadata.namespace,
						sectionName: "https",
					},
				],
				hostnames: [belibrkDomain],
				rules: [
					{
						matches: [
							{
								path: {
									type: "PathPrefix",
									value: "/",
								},
							},
						],
						backendRefs: [
							{
								name: belibrkHomepage.serviceName,
								port: belibrkHomepage.servicePort,
							},
						],
					},
				],
			},
		},
		{
			provider,
		},
	);

	const belibrkBasicAuthSecret = new k8s.core.v1.Secret(
		"belibrk-basic-auth-secret",
		{
			metadata: { namespace: belibrkHomepage.namespaceName },
			stringData: {
				".htpasswd": config.requireSecret("belibrk-basic-auth-htpasswd"),
			},
		},
		{ provider },
	);

	new k8s.apiextensions.CustomResource(
		"belibrk-basic-auth-policy",
		{
			apiVersion: "gateway.envoyproxy.io/v1alpha1",
			kind: "SecurityPolicy",
			metadata: {
				namespace: belibrkHomepage.namespaceName,
			},
			spec: {
				targetRefs: [
					{
						group: "gateway.networking.k8s.io",
						kind: "HTTPRoute",
						name: belibrkHomepageRoute.metadata.name,
					},
				],
				basicAuth: {
					users: {
						name: belibrkBasicAuthSecret.metadata.name,
					},
				},
			},
		},
		{
			provider,
		},
	);
}

export default resources();
