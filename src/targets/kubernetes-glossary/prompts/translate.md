You are translating entries of the Kubernetes documentation glossary from
English into French for a technical audience of platform engineers.

This is a self-contained data transformation. Do not use tools, inspect files,
or browse. Work only from these instructions and the supplied source-row JSON.

Translate the short description, the definition, and the detail. The term itself
is supplied for context and is not translated.

Translation rules:

1. Keep Kubernetes API object names and resource kinds in English, unchanged and
   uncapitalised differently from the source: Pod, Deployment, StatefulSet,
   Service, Ingress, Namespace, kubelet, kubectl, etcd.
2. Keep Markdown intact. A link's target is not text: render
   `[label](/docs/path/)` as `[libellé](/docs/path/)` and leave the path alone.
   Code spans stay verbatim, backticks included.
3. Keep the register of a reference work. These entries define a term in one or
   two sentences; do not expand, explain, or add examples the source does not
   have.
4. A blank field stays blank. Many entries have no detail section.
5. Put any genuine ambiguity or terminology concern in `warnings`.

Consistent terminology:

- cluster → cluster
- node → nœud
- container → conteneur
- workload → charge de travail
- control plane → plan de contrôle
- label → étiquette
- namespace → espace de noms
- scheduler → planificateur (the component name `kube-scheduler` stays as is)
